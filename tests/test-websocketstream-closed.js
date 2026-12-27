import assert from 'neko:assert';

import { CLOSE, closePayload, createWsPeerServer } from './helpers/scripted-ws-peer.js';

// `closed` gives the code and the reason of a peer that closes the connection, or our own if we close
// it.

const actions = {
    code: peer => peer.send(CLOSE, closePayload(4001, 'bye')),
    empty: peer => peer.send(CLOSE),
    answer: async peer => {
        await peer.next();
        await peer.send(CLOSE, closePayload(1001, 'peer'));
    },
};
const server = await createWsPeerServer(async peer => {
    const { payload } = await peer.next();

    await actions[new TextDecoder().decode(payload)](peer);
    await peer.next();
    peer.close();
});

async function run(action, close = () => {}) {
    const wss = new WebSocketStream(server.url);
    const { readable, writable } = await wss.opened;
    const writer = writable.getWriter();
    const read = readable.getReader().read().then(({ done }) => done ? 'done' : 'a message');

    await writer.write(action);
    writer.releaseLock();
    close(wss, writable);

    return [ await wss.closed, await read ];
}

try {
    assert.eq(await run('code'), [ { closeCode: 4001, reason: 'bye' }, 'done' ]);
    assert.eq(await run('empty'), [ { closeCode: 1005, reason: '' }, 'done' ]);

    assert.eq(await run('answer', wss => wss.close({ closeCode: 4002, reason: 'mine' })),
        [ { closeCode: 4002, reason: 'mine' }, 'done' ]);
    assert.eq(await run('answer', wss => wss.close()), [ { closeCode: 1005, reason: '' }, 'done' ]);
    assert.eq(await run('answer', (_wss, writable) => writable.close()), [ { closeCode: 1005, reason: '' }, 'done' ]);
    assert.eq(await run('answer', wss => {
        wss.close({ closeCode: 4002, reason: 'first' });
        wss.close({ closeCode: 4003, reason: 'second' });
    }), [ { closeCode: 4002, reason: 'first' }, 'done' ]);
} finally {
    server.close();
}
