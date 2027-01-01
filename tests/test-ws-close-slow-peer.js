import assert from 'neko:assert';

import { CLOSE, closePayload, createWsPeerServer } from './helpers/scripted-ws-peer.js';

// The system takes this 1 MB and the Close frame at once, but the server needs longer than 15 seconds
// to read as far as that frame. The WebSocket has to wait for its answer, as in Node.js.

// On Windows neko can't tell how much the server has read, so the 15 seconds are all it gets. On macOS the
// server's system sometimes takes all of it at once, and then nothing shows that the server is slow.
if ([ 'Windows', 'macOS' ].includes(navigator.userAgentData.platform)) {
    neko.exit(0);
}

const SIZE = 1024 * 1024;
const { promise, resolve, reject } = Promise.withResolvers();
const server = await createWsPeerServer(async peer => {
    await peer.readSlowly(17, 40_000);

    let size = 0;
    let frame;

    while ((frame = await peer.next()) && frame.opcode !== CLOSE) {
        size += frame.payload.length;
    }

    await peer.send(CLOSE, closePayload(4001)).catch(() => {});
    await peer.end().catch(() => {});
    resolve(size);
});

try {
    const ws = new WebSocket(server.url);

    ws.onopen = () => {
        ws.send(new Uint8Array(SIZE));
        ws.close(4001);
    };
    ws.onerror = event => reject(new Error(event.message));

    const closed = new Promise(resolve => ws.onclose = resolve);

    assert.eq(await promise, SIZE);

    const { code, wasClean } = await closed;

    assert.eq({ code, wasClean }, { code: 4001, wasClean: true });
} finally {
    server.close();
}
