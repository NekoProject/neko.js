import assert from 'neko:assert';

import { checkMessages, sendMessages } from './helpers/large-messages.js';
import { CLOSE, closePayload, createWsPeerServer } from './helpers/scripted-ws-peer.js';

// Messages that are still in the queue when the peer's Close frame comes go out before it is answered.

const received = Promise.withResolvers();
const server = await createWsPeerServer(async peer => {
    const first = await peer.next();

    // The large ones can't be out yet.
    await peer.send(CLOSE, closePayload(4001, 'bye'));
    received.resolve([ new TextDecoder().decode(first.payload), ...await peer.rest() ]);
});

try {
    const ws = new WebSocket(server.url);
    const closed = new Promise(resolve => ws.addEventListener('close', resolve));

    ws.onopen = () => sendMessages(data => ws.send(data));

    const messages = await received.promise;

    assert.eq(messages.pop(), { code: 4001, reason: 'bye' }, 'the answer is the last');
    await checkMessages(messages);

    const { code, reason, wasClean } = await closed;

    assert.eq([ code, reason, wasClean, ws.bufferedAmount ], [ 4001, 'bye', true, 0 ]);
} finally {
    server.close();
}
