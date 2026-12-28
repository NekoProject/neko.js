import assert from 'neko:assert';

import { createEchoServer } from './helpers/echo-server.js';

// close() converts the reason to a string once: what is checked against the limit of
// 123 bytes is what the peer gets.

const { server, wsUrl } = createEchoServer();

async function closeWith(reason) {
    const ws = new WebSocket(wsUrl);
    const { promise, resolve, reject } = Promise.withResolvers();

    ws.onopen = () => {
        try {
            assert.throws(() => ws.close(3000, Symbol('x')), TypeError);
            assert.eq(ws.readyState, WebSocket.OPEN, 'a reason that has no string does not close');
            ws.close(3000, reason);
        } catch (e) {
            reject(e);
        }
    };

    ws.onclose = resolve;

    const { code, reason: echoed } = await promise;

    return [ code, echoed ];
}

assert.eq(await closeWith(123), [ 3000, '123' ]);
assert.eq(await closeWith(null), [ 3000, 'null' ]);

let conversions = 0;

assert.eq(await closeWith({ toString: () => `${++conversions}`.repeat(100) }), [ 3000, '1'.repeat(100) ]);
assert.eq(conversions, 1);

const stream = new WebSocketStream(wsUrl);

await stream.opened;
stream.close({ closeCode: 3000, reason: 123 });
assert.eq((await stream.closed).reason, '123');

await server.close();
