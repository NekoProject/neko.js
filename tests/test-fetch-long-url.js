import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// The path and query of a URL are sent whole, however long, as in Node.

let path, extra = '';
const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        path = head.split(' ')[1];
        await conn.write(`HTTP/1.1 200 OK\r\n${extra}Content-Length: 2\r\n\r\nok`);
    }
});

async function xhr(url) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const request = new XMLHttpRequest();

    request.open('GET', url);
    request.onload = () => resolve(request.responseText);
    request.onerror = () => reject(new Error('XMLHttpRequest failed'));
    request.send();

    return await promise;
}

async function websocket(url) {
    const { promise, resolve } = Promise.withResolvers();

    // the server does not accept it
    new WebSocket(url.replace('http:', 'ws:')).onclose = () => resolve('ok');

    return await promise;
}

try {
    // Windows has paths of up to 260 characters, macOS 1024, Linux 4096. The last
    // ones are longer than what libwebsockets has for a request, and more.
    for (const length of [ 300, 1500, 5005, 20000, 200000 ]) {
        const query = `x?q=${'a'.repeat(length - 8)}END`;

        for (const [ name, get ] of Object.entries({
            fetch: async url => (await fetch(url)).text(),
            XMLHttpRequest: xhr,
            WebSocket: websocket,
        })) {
            path = undefined;
            assert.eq(await get(server.url + query), 'ok');
            assert.eq(path?.length, length, `${name}: length of the path`);
            assert.ok(path === `/${query}`, `${name}: the path of ${length} characters`);
        }
    }

    // The path takes none of the room there is for the response.
    extra = Array.from({ length: 4 }, (_, i) => `x-${i}: ${'b'.repeat(3000)}\r\n`).join('');

    const response = await fetch(`${server.url}?${'a'.repeat(15000)}`);

    assert.eq(await response.text(), 'ok');
    assert.eq(response.headers.get('x-3')?.length, 3000);
} finally {
    server.close();
}
