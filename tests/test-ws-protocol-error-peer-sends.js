import assert from 'neko:assert';

import { TEXT, createWsPeerServer } from './helpers/scripted-ws-peer.js';

// A server that breaks the protocol has failed the connection. That it goes on sending must not keep
// the WebSocket from saying so.

let interval;
const server = await createWsPeerServer(async peer => {
    // Once the WebSocket is open.
    await peer.next();
    // 3 is no opcode.
    await peer.send(3);
    interval = setInterval(() => peer.send(TEXT, [ 65 ]).catch(() => {}), 500);
});

try {
    const ws = new WebSocket(server.url);
    const start = performance.now();
    const events = [];

    ws.onopen = () => ws.send('hello');
    ws.onerror = () => events.push('error');

    const { code } = await new Promise(resolve => ws.onclose = resolve);
    const seconds = (performance.now() - start) / 1000;

    assert.eq({ events, code }, { events: [ 'error' ], code: 1006 });
    assert.ok(seconds < 20, `took ${seconds} s`);
} finally {
    clearInterval(interval);
    server.close();
}
