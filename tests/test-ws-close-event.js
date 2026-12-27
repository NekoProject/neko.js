import assert from 'neko:assert';

import { CLOSE, TEXT, closePayload, createWsPeerServer } from './helpers/scripted-ws-peer.js';

// The close event has the code of the peer's Close frame, and is clean if there was one. Without one
// the code is 1006, after an error event.

const actions = {
    // The peer starts it.
    code: peer => peer.send(CLOSE, closePayload(4001, 'bye é')),
    empty: peer => peer.send(CLOSE),
    drop: peer => peer.close(),
    // The peer breaks the protocol.
    reserved: peer => peer.send(CLOSE, closePayload(1005)),
    opcode: peer => peer.send(15),
    // The client starts it, and the peer answers.
    echo: async peer => peer.send(CLOSE, (await peer.next()).payload),
    other: async peer => {
        await peer.next();
        await peer.send(TEXT, [ 97 ]);
        await peer.send(CLOSE, closePayload(1001, 'other'));
    },
    none: async peer => {
        await peer.next();
        peer.close();
    },
    // Both start it.
    both: async peer => {
        await peer.send(CLOSE, closePayload(4002, 'peer'));
        await peer.next();
    },
};
const server = await createWsPeerServer(async peer => {
    const { payload } = await peer.next();

    await actions[new TextDecoder().decode(payload)](peer);
    // Its answer, or the end.
    await peer.next();
    peer.close();
});

function run(action, closes) {
    const { promise, resolve } = Promise.withResolvers();
    const events = [];
    const ws = new WebSocket(server.url);

    ws.onopen = () => {
        ws.send(action);

        if (closes) {
            ws.close(4001, 'mine');
        }
    };
    ws.onmessage = () => events.push('message');
    ws.onerror = () => events.push('error');
    ws.onclose = event => resolve([ ...events, event.code, event.reason, event.wasClean ]);

    return promise;
}

try {
    assert.eq(await run('code'), [ 4001, 'bye é', true ], 'a code');
    assert.eq(await run('empty'), [ 1005, '', true ], 'no code');
    assert.eq(await run('drop'), [ 'error', 1006, '', false ], 'no Close frame');
    assert.eq(await run('reserved'), [ 'error', 1006, '', false ], 'a code that may not be sent');
    assert.eq(await run('opcode'), [ 'error', 1006, '', false ], 'a frame that does not exist');

    assert.eq(await run('echo', true), [ 4001, 'mine', true ], 'answered with the same');
    assert.eq(await run('other', true), [ 1001, 'other', true ], 'answered with another code');
    assert.eq(await run('none', true), [ 'error', 1006, '', false ], 'not answered');

    const [ code, , wasClean ] = await run('both', true);

    assert.ok(code === 4002 && wasClean, `both at once: ${code}`);
} finally {
    server.close();
}
