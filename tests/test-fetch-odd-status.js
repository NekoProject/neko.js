import assert from 'neko:assert';
import { createScriptedH1Server } from './helpers/scripted-h1-server.js';

// A server may send a status that means nothing and that the constructor of Response
// refuses. It is for the caller to judge, and no reason for the program to end.

const server = await createScriptedH1Server(async conn => {
    for (let head; (head = await conn.head()) !== undefined;) {
        conn.write(`HTTP/1.1 ${head.split(' ')[1].slice(1)} Odd\r\nContent-Length: 4\r\n\r\nbody`);
    }
});

try {
    for (const status of [ 600, 999 ]) {
        const response = await fetch(new URL(status, server.url));

        assert.eq(response.status, status, `${status}: status`);
        assert.eq(response.ok, false, `${status}: ok`);
        assert.eq(response.clone().status, status, `${status}: the clone`);
        assert.eq(await response.text(), 'body', `${status}: body`);
        assert.throws(() => new Response('body', { status }), RangeError, `${status}: the constructor`);
    }
} finally {
    server.close();
}
