import assert from 'neko:assert';

import { createEchoServer } from './helpers/echo-server.js';

// close() refuses a code or a reason that may not be sent, whatever the state of the
// connection is, and then changes nothing.

const { server, wsUrl } = createEchoServer();

function check(ws, state) {
    const refuses = (args, name, code) => {
        let error;

        try {
            ws.close(...args);
        } catch (e) {
            error = e;
        }

        const label = `${state}: ${args.map(String).join().slice(0, 20)}`;

        assert.ok(error instanceof DOMException, label);
        assert.eq([ error.name, error.code ], [ name, code ], label);
        assert.eq(ws.readyState, WebSocket[state], label);
    };

    for (const code of [ 5, 0, -1, 999, 1001, 1005, 1006, 2999, 5000, 65536 + 1000, NaN, Infinity, null, 'abc' ]) {
        refuses([ code ], 'InvalidAccessError', DOMException.INVALID_ACCESS_ERR);
    }

    for (const code of [ undefined, 1000, 4999 ]) {
        refuses([ code, 'x'.repeat(124) ], 'SyntaxError', DOMException.SYNTAX_ERR);
        refuses([ code, 'é'.repeat(62) ], 'SyntaxError', DOMException.SYNTAX_ERR);
    }

    refuses([ 5, 'x'.repeat(124) ], 'InvalidAccessError', DOMException.INVALID_ACCESS_ERR);

    for (const args of [ [ Symbol('x') ], [ 1000, Symbol('x') ], [ 5, Symbol('x') ] ]) {
        assert.throws(() => ws.close(...args), TypeError, state);
        assert.eq(ws.readyState, WebSocket[state]);
    }
}

const ws = new WebSocket(wsUrl);

check(ws, 'CONNECTING');
await new Promise(resolve => ws.addEventListener('open', resolve));
check(ws, 'OPEN');

const closed = new Promise(resolve => ws.addEventListener('close', resolve));

ws.close(3000, 'x'.repeat(123));
check(ws, 'CLOSING');
ws.close(4000, 'again');

const { code, reason, wasClean } = await closed;

assert.eq([ code, reason, wasClean ], [ 3000, 'x'.repeat(123), true ]);
check(ws, 'CLOSED');
ws.close();
ws.close(4000, 'again');

await server.close();
