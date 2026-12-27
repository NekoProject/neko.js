import assert from 'neko:assert';

import { rawHttp1 } from './helpers/raw-http1.js';

// Headers takes no name that is no token. A request with one gets a 400, as from Node, in a
// WebSocket upgrade too, where the error once ended the server.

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
const upgrade = [
    'Connection: Upgrade', 'Upgrade: websocket', 'Sec-WebSocket-Version: 13', 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==',
];

for (const [ kind, headers ] of Object.entries({ request: [ 'Connection: close' ], upgrade })) {
    const answer = await rawHttp1(server.port, [ 'GET / HTTP/1.1', 'Host: x', 'a(b): c', ...headers, '', '' ].join('\r\n'));

    assert.eq(answer.split('\r\n')[0], 'HTTP/1.1 400 Bad Request', kind);
}

assert.eq(calls, 0, 'the handler is not called');
assert.eq(await (await fetch(`http://127.0.0.1:${server.port}/`)).text(), 'ok', 'the server goes on');
