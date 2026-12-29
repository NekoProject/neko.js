import assert from 'neko:assert';

import { checkMessages, sendMessages } from './helpers/large-messages.js';
import { CLOSE, TEXT, closePayload, connectWsPeer } from './helpers/scripted-ws-peer.js';

// A client that sends a request and closes at once still gets the messages of neko.serve, before its
// Close frame is answered.

const enc = new TextEncoder();
const closed = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        message(ws, data) {
            if (data === 'small') {
                ws.sendText('a');
                ws.sendText('b');
            } else {
                sendMessages(data => typeof data === 'string' ? ws.sendText(data) : ws.sendBinary(data));
            }
        },
        close(ws, code, reason) {
            closed.push([ code, reason, ws.bufferedAmount ]);
        },
    },
});

async function ask(what) {
    const peer = await connectWsPeer(server.port);

    await peer.send(TEXT, enc.encode(what));
    await peer.send(CLOSE, closePayload(4001, what));

    const messages = await peer.rest();

    peer.close();
    assert.eq(messages.pop(), { code: 4001, reason: what }, 'the answer is the last');

    return messages;
}

try {
    assert.eq(await ask('small'), [ 'a', 'b' ]);
    await checkMessages(await ask('large'));
} finally {
    await server.close();
}

// Only now, as the close handler waits for the client to end the connection too.
assert.eq(closed, [ [ 4001, 'small', 0 ], [ 4001, 'large', 0 ] ]);
