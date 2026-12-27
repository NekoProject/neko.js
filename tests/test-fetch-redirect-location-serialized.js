import assert from 'neko:assert';

import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A Location is sent the way the URL class writes it, whatever is in it.

let location;

const server = await createScriptedH1Server(async conn => {
    let head;

    while ((head = await conn.head()) !== undefined) {
        const line = head.split('\r\n')[0];

        await conn.write(line === 'GET /start HTTP/1.1'
            ? `HTTP/1.1 302 Found\r\nLocation: ${location}\r\nContent-Length: 0\r\n\r\n`
            : `HTTP/1.1 200 OK\r\nContent-Length: ${head.length}\r\n\r\n${head}`);
    }
});

try {
    for (const [ value, sent ] of [
        [ '/a b HTTP/1.1', '/a%20b%20HTTP/1.1' ],
        [ `${server.url}a b HTTP/1.1`, '/a%20b%20HTTP/1.1' ],
        [ '/a\tb', '/ab' ],
        [ '/a HTTP/1.1\nInjected: yes', '/a%20HTTP/1.1' ],
        [ '/a HTTP/1.1\rInjected: yes', '/a%20HTTP/1.1' ],
    ]) {
        location = value;

        const head = (await (await fetch(`${server.url}start`)).text()).split('\r\n');

        assert.eq(head[0], `GET ${sent} HTTP/1.1`, `${JSON.stringify(value)}: request line`);
        assert.ok(!head.some(line => line.startsWith('Injected')), `${JSON.stringify(value)}: no other header`);
    }
} finally {
    server.close();
}
