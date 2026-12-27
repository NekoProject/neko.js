import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// As test-serve-invalid-host.js, in a WebSocket upgrade, where the error would end the server if
// nothing caught it.

let calls = 0;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    websocket: { message() {} },
    fetch(req, { server }) {
        calls++;

        return server.upgrade(req) ? undefined : new Response('ok');
    },
});

for (const host of [ 'a b', 'x:99999', '[::1', 'user@x', 'x\\admin?', 'x/admin', 'x?', 'x#' ]) {
    const answer = await rawHttp1(server.port, [
        'GET /a HTTP/1.1', `Host: ${host}`, 'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13',
        'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==', '',
        'GET /a HTTP/1.1', `Host: ${host}`, 'Connection: close', '', '',
    ].join('\r\n'));

    assert.eq(answer.split('\r\n')[0], 'HTTP/1.1 400 Bad Request', `Host: ${host}`);
}

assert.eq(calls, 0, 'the handler is not called');
assert.eq(await (await fetch(`http://127.0.0.1:${server.port}/`)).text(), 'ok', 'the server goes on');
