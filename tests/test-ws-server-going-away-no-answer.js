import assert from 'neko:assert';

import { connectWsPeer } from './helpers/scripted-ws-peer.js';

// Clients that don't answer the Close frame of server.close(), or don't even read, are cut off after 5 seconds.

const codes = [];
const sockets = [];
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        open(ws) {
            sockets.push(ws);
        },
        close(ws, code) {
            codes.push(code);
        },
    },
});
const silent = await connectWsPeer(server.port);
const stalled = await connectWsPeer(server.port);

for (let i = 0; i < 200; i++) {
    sockets[1].sendBinary(new Uint8Array(100_000));
}

const start = performance.now();

await server.close();

const seconds = (performance.now() - start) / 1000;

assert.eq(codes, [ 1006, 1006 ]);
assert.ok(seconds > 4.5 && seconds < 10, `server.close() took ${seconds} s`);
silent.close();
stalled.close();
