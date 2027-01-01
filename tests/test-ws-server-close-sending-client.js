import assert from 'neko:assert';

import { TEXT, connectWsPeer } from './helpers/scripted-ws-peer.js';

// ws.close() also has to get rid of a client that goes on sending instead of answering the Close frame.

const { promise, resolve } = Promise.withResolvers();
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        open(ws) {
            ws.close(4001);
        },
        close(ws, code) {
            resolve(code);
        },
    },
});

try {
    const peer = await connectWsPeer(server.port);
    const start = performance.now();
    const interval = setInterval(() => peer.send(TEXT, [ 65 ]).catch(() => {}), 500);
    const code = await promise;
    const seconds = (performance.now() - start) / 1000;

    clearInterval(interval);
    peer.close();
    assert.eq(code, 1006);
    assert.ok(seconds < 20, `took ${seconds} s`);
} finally {
    await server.close();
}
