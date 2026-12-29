import assert from 'neko:assert';

import { CLOSE, closePayload, createWsPeerServer } from './helpers/scripted-ws-peer.js';

// Once the peer's Close frame came, a write fails like after the end of the connection, though earlier
// messages are still going out.

const server = await createWsPeerServer(peer => peer.send(CLOSE, closePayload(4001)));

try {
    const wss = new WebSocketStream(server.url);
    const { writable } = await wss.opened;
    const writer = writable.getWriter();
    let error;

    writer.closed.catch(() => {});
    // More than the network takes, for the peer reads nothing.
    await writer.write(new Uint8Array(32 * 1024 * 1024));

    while (!error) {
        await new Promise(resolve => setTimeout(resolve, 5));
        await writer.write('too late').catch(e => {
            error = e;
        });
    }

    assert.eq([ error.name, error.message ], [ 'InvalidStateError', 'WebSocket closed' ]);

    let isClosed = false;

    wss.closed.then(() => {
        isClosed = true;
    });
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.eq(isClosed, false, 'the connection is still there');

    server.close();
    assert.eq(await wss.closed, { closeCode: 4001, reason: '' });
} finally {
    server.close();
}
