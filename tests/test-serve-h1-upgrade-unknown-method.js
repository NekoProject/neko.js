import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// A WebSocket handshake is held to the same methods as any other request.

let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: { message() {} },
    fetch(req, { server }) {
        calls++;
        server.upgrade(req);
    },
});
const answer = await rawHttp1(server.port, [
    'FOO / HTTP/1.1', 'Host: x', 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13',
    'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '', '',
].join('\r\n'));

assert.ok(answer.startsWith('HTTP/1.1 400 '), answer.split('\r\n')[0]);
assert.eq(calls, 0, 'the handler is not called');
