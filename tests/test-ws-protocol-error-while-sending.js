import assert from 'neko:assert';

import { createWsPeerServer } from './helpers/scripted-ws-peer.js';

// A server that breaks the protocol fails the connection at once, also if it doesn't read, so that much of
// what was sent can't go and there is no room for a Close frame.

let start;
const server = await createWsPeerServer(async peer => {
    await peer.next();
    await new Promise(resolve => setTimeout(resolve, 300));
    start = performance.now();
    await peer.write(new Uint8Array([ 0x8f, 0 ]));
});

try {
    const ws = new WebSocket(server.url);
    const events = [];

    ws.onopen = () => {
        ws.send('ready');
        ws.send(new Uint8Array(20_000_000));
    };
    ws.onerror = () => events.push('error');

    const { code } = await new Promise(resolve => ws.onclose = resolve);
    const seconds = (performance.now() - start) / 1000;

    assert.eq({ events, code }, { events: [ 'error' ], code: 1006 });
    // It used to wait for 5 seconds for the server to read.
    assert.ok(seconds < 3, `took ${seconds} s`);
} finally {
    server.close();
}
