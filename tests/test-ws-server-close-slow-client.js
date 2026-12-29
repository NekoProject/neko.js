import assert from 'neko:assert';

import { CLOSE, TEXT, closePayload, connectWsPeer } from './helpers/scripted-ws-peer.js';

// Once either side closes, neko.serve cuts off a client that takes nothing for 15 seconds, but not one
// that keeps reading and only takes longer than that for a frame.

const SIZE = 6 * 1024 * 1024;
const opened = [];
const closed = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        open(ws) {
            opened.push(ws);
            ws.sendBinary(new Uint8Array(SIZE));
        },
        message(ws) {
            ws.close(4001);
        },
        close(ws, code) {
            closed.push(code);
        },
    },
});

async function receive(peer, ws, opcode, payload) {
    await peer.send(opcode, payload);
    await new Promise(resolve => setTimeout(resolve, 200));

    // What is left to send goes down by 1 MB when neko.serve starts with the next frame.
    const left = ws.bufferedAmount;

    await peer.readWhile(() => ws.bufferedAmount === left);
    await peer.readSlowly(17, 30_000);

    let size = 0;
    let frame;

    while ((frame = await peer.next()) && frame.opcode !== CLOSE) {
        size += frame.payload.length;
    }

    if (frame && opcode !== CLOSE) {
        await peer.send(CLOSE, frame.payload);
        await peer.next();
    }

    peer.close();

    return size;
}

try {
    const peers = [ await connectWsPeer(server.port), await connectWsPeer(server.port) ];
    const sizes = await Promise.all([
        receive(peers[0], opened[0], TEXT, []),
        receive(peers[1], opened[1], CLOSE, closePayload(4002)),
    ]);

    assert.eq(sizes, [ SIZE, SIZE ]);
} finally {
    await server.close();
}

// Only now, as the close handler waits for the client to end the connection too.
assert.eq(closed.sort(), [ 4001, 4002 ]);
