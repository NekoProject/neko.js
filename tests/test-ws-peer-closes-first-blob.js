import assert from 'neko:assert';

import { CLOSE, closePayload, createWsPeerServer } from './helpers/scripted-ws-peer.js';

// The peer's Close frame comes while a Blob is still being read: the answer waits for that message and
// those behind it. Meanwhile the socket is closing, and takes no more messages.

const received = Promise.withResolvers();
const server = await createWsPeerServer(async peer => {
    await peer.next();
    await peer.send(CLOSE, closePayload(4001));
    received.resolve(await peer.rest());
});

try {
    const ws = new WebSocket(server.url);
    const closed = new Promise(resolve => ws.addEventListener('close', resolve));
    const blob = new Blob([ 'blob' ]);
    const read = Promise.withResolvers();

    blob.arrayBuffer = () => read.promise;
    ws.onopen = () => {
        ws.send('first');
        ws.send(blob);
        ws.send('last');
    };

    while (ws.readyState !== WebSocket.CLOSING && ws.readyState !== WebSocket.CLOSED) {
        await new Promise(resolve => setTimeout(resolve, 5));
    }

    assert.eq(ws.readyState, WebSocket.CLOSING);
    ws.send('too late');
    ws.close(4002, 'too late');
    // Long enough to see an answer that doesn't wait.
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.eq(ws.readyState, WebSocket.CLOSING, 'it waits for the Blob');
    read.resolve(new TextEncoder().encode('blob').buffer);

    assert.eq(await received.promise, [ new TextEncoder().encode('blob'), 'last', { code: 4001, reason: '' } ]);

    const { code, reason, wasClean } = await closed;

    assert.eq([ code, reason, wasClean ], [ 4001, '', true ]);
} finally {
    server.close();
}
