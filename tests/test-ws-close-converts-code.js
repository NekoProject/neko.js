import assert from 'neko:assert';

import { createEchoServer } from './helpers/echo-server.js';

// close() converts the code to an integer once, before it converts the reason and
// checks either of them.

const { server, wsUrl } = createEchoServer();

async function closeWith(...args) {
    const ws = new WebSocket(wsUrl);

    await new Promise(resolve => ws.addEventListener('open', resolve));

    const closed = new Promise(resolve => ws.addEventListener('close', resolve));

    ws.close(...args);

    return (await closed).code;
}

assert.eq(await closeWith('1000'), 1000);
assert.eq(await closeWith('3000'), 3000);
assert.eq(await closeWith([ 4999 ]), 4999);
assert.eq(await closeWith(999.5), 1000);
assert.eq(await closeWith(1000.5), 1000);
assert.eq(await closeWith(2999.6), 3000);
assert.eq(await closeWith(4999.4), 4999);

const calls = [];
const code = { valueOf: () => calls.push('code') && 3001 };
const reason = { toString: () => calls.push('reason') && 'bye' };

assert.eq(await closeWith(code, reason), 3001);
assert.eq(calls, [ 'code', 'reason' ]);

const ws = new WebSocket(wsUrl);

await new Promise(resolve => ws.addEventListener('open', resolve));
assert.throws(() => ws.close(4999.5), { name: 'InvalidAccessError' });

// The conversion may close the connection itself. The first close() wins.
const closed = new Promise(resolve => ws.addEventListener('close', resolve));

ws.close({
    valueOf() {
        ws.close(3001);

        return 3002;
    }
});
assert.eq((await closed).code, 3001);

await server.close();
