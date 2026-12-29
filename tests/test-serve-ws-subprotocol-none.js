import assert from 'neko:assert';

import { wsHandshake } from './helpers/ws-handshake.js';

// A server need not choose one of the subprotocols that the client offers. The client gets its WebSocket
// then, and no Sec-WebSocket-Protocol header (RFC 6455 §4.2.2).

const options = {
    '/no-options': undefined,
    '/no-headers': { data: 1 },
    '/other-headers': { headers: { 'x-other': '1' } },
    '/empty': { headers: { 'Sec-WebSocket-Protocol': '' } },
};

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req, options[new URL(req.url).pathname]);
    },
    websocket: {},
});

for (const path of Object.keys(options)) {
    for (const offers of [
        [ 'a' ],
        [ 'a, b' ],
        [ 'a', 'b' ],
        // the name that httpserver.c has for its own callback
        [ 'tjs-http' ],
        // longer than what libwebsockets looks through by itself
        [ 'a'.repeat(100) ],
        [ Array.from({ length: 50 }, (_, i) => `name-${i}`).join(', ') ],
    ]) {
        const head = await wsHandshake(server.port, path, ...offers);

        assert.ok(head.startsWith('HTTP/1.1 101 '), `${path}, ${offers}: ${head}`);
        assert.notOk(/^sec-websocket-protocol:/im.test(head), `${path}, ${offers}: ${head}`);
        assert.eq(/^x-other: 1$/im.test(head), path === '/other-headers', `${path}, ${offers}: ${head}`);
    }
}
