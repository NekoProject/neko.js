import assert from 'neko:assert';
import { rawHttp1 } from './helpers/raw-http1.js';

// A handler can clone a request whose method can't be given to the constructor of
// Request. Making another one from it, which fetch() does too, is still refused.

const refused = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    async fetch(req) {
        const clone = req.clone();

        try {
            new Request(req);
        } catch (e) {
            refused.push(e.name);
        }

        return new Response(`${clone.method} ${clone.url === req.url} ${clone.headers.get('x-test')}`);
    },
});

try {
    for (const method of [ 'TRACE', 'PROPFIND', 'GET' ]) {
        const answer = await rawHttp1(server.port, `${method} / HTTP/1.1\r\nHost: a\r\nX-Test: 1\r\nConnection: close\r\n\r\n`);

        assert.eq(answer.split('\r\n\r\n')[1], `${method} true 1`, method);
    }

    assert.eq(refused, [ 'TypeError' ], 'new Request() refuses TRACE only');
} finally {
    await server.close();
}
