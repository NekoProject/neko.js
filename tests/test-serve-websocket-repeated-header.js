import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// As test-serve-repeated-header.js, in a WebSocket upgrade.

let seen;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: { message() {} },
    fetch(req) {
        seen = req.headers.get('x-user');

        // not upgraded, so the server closes the connection
        return new Response();
    },
});

await rawHttp1(server.port, [
    'GET / HTTP/1.1', 'Host: x', 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13',
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', 'X-User: one', 'X-User: two', '', '',
].join('\r\n'));

assert.eq(seen, 'one, two');
