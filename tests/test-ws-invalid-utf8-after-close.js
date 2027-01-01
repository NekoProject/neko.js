import assert from 'neko:assert';

import { CLOSE, TEXT, createWsPeerServer, parseClose } from './helpers/scripted-ws-peer.js';

// As in Node.js, a WebSocket doesn't look at the messages that come after close(). One that isn't UTF-8
// must not cost the server what was sent before close() and is still on its way.

const SIZE = 8_000_000;
const { promise, resolve } = Promise.withResolvers();
const server = await createWsPeerServer(async peer => {
    await peer.send(TEXT, [ 0xff ]);
    await new Promise(resolve => setTimeout(resolve, 300));

    let size = 0;
    let frame;

    while ((frame = await peer.next()) && frame.opcode !== CLOSE) {
        size += frame.payload.length;
    }

    resolve([ size, parseClose(frame) ]);
    peer.close();
});

try {
    const ws = new WebSocket(server.url);

    ws.onopen = () => {
        ws.send(new Uint8Array(SIZE));
        ws.close(4001);
    };

    assert.eq(await promise, [ SIZE, { code: 4001, reason: '' } ]);
} finally {
    server.close();
}
