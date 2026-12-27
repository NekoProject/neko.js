import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A line break or a space in the URL must not end the request line, or what
// comes after it would be sent as headers. As in Node, the URL is sent the way
// the URL class writes it.

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        await conn.write(`HTTP/1.1 200 OK\r\nContent-Length: ${head.length}\r\n\r\n${head}`);
    }
});

const assigned = url => {
    const request = new Request(server.url);

    request.url = url;

    return request;
};

try {
    for (const [ path, sent ] of [
        [ 'a HTTP/1.1\r\nInjected: yes\r\nX: ', '/a%20HTTP/1.1Injected:%20yesX:' ],
        [ 'a HTTP/1.1\nInjected: yes\nX: ', '/a%20HTTP/1.1Injected:%20yesX:' ],
        [ 'a?b HTTP/1.1\r\nInjected: yes\r\nX: ', '/a?b%20HTTP/1.1Injected:%20yesX:' ],
        [ 'a\tb"é', '/ab%22%C3%A9' ],
    ]) {
        const url = server.url + path;

        for (const [ name, input ] of [
            [ 'string', url ],
            [ 'Request', new Request(url) ],
            [ 'Request with its url assigned', assigned(url) ],
        ]) {
            const message = `${name}, ${JSON.stringify(path)}`;
            const response = await fetch(input);
            const head = (await response.text()).split('\r\n');

            assert.eq(head[0], `GET ${sent} HTTP/1.1`, `${message}: request line`);
            assert.ok(!head.some(line => line.startsWith('Injected')), `${message}: no other header`);
            assert.eq(response.url, new URL(url).href, `${message}: response.url`);
        }
    }
} finally {
    server.close();
}
