import assert from 'neko:assert';

import { CLOSE, closePayload, createWsPeerServer } from './helpers/scripted-ws-peer.js';

// A server can only answer the Close frame after the message that it is sending. While that arrives, the
// WebSocket has to wait, also for longer than 15 seconds.

const SECONDS = 17;
const PART = 1000;
const server = await createWsPeerServer(async peer => {
    // One frame of SECONDS * PART bytes, a part each second.
    await peer.write(new Uint8Array([ 0x82, 126, SECONDS * PART >> 8, SECONDS * PART & 0xff ]));

    for (let i = 0; i < SECONDS; i++) {
        await peer.write(new Uint8Array(PART));
        await new Promise(resolve => setTimeout(resolve, 1000));
    }

    await peer.send(CLOSE, closePayload(4001));
    await peer.end();
});

try {
    const ws = new WebSocket(server.url);

    ws.onopen = () => ws.close(4001);

    const { code, wasClean } = await new Promise(resolve => ws.onclose = resolve);

    assert.eq({ code, wasClean }, { code: 4001, wasClean: true });
} finally {
    server.close();
}
