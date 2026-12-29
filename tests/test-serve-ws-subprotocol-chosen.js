import assert from 'neko:assert';

import { wsHandshake } from './helpers/ws-handshake.js';

// The client gets the subprotocol the handler chooses as it is, whatever its name. A client that offered none
// gets none: it would have to fail the connection (RFC 6455 §4.1).

let chosen;

await using server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req, { headers: { 'Sec-WebSocket-Protocol': chosen } });
    },
    websocket: {},
});

const list = Array.from({ length: 50 }, (_, i) => `name-${i}`);

for (const [ offers, name ] of [
    [ [ 'a' ], 'a' ],
    [ [ 'a, b' ], 'b' ],
    [ [ 'a', 'b' ], 'b' ],
    [ [ list.join(', ') ], list.at(-1) ],
    [ [ 'a'.repeat(1000) ], 'a'.repeat(1000) ],
    [ [ '!#$%&\'*+-.^_`|~0aZ' ], '!#$%&\'*+-.^_`|~0aZ' ],
    // up to the client, as with the `ws` package of Node
    [ [ 'a' ], 'b' ],
    [ [], 'a' ],
]) {
    chosen = name;

    const head = await wsHandshake(server.port, '/', ...offers);
    const got = head.split('\r\n').filter(line => /^sec-websocket-protocol:/i.test(line));

    assert.ok(head.startsWith('HTTP/1.1 101 '), `${offers}: ${head}`);
    assert.deepEqual(got.map(line => line.split(': ')[1]), offers.length ? [ name ] : [], `${offers}: ${head}`);
}
