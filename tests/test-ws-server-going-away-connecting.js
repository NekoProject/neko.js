import assert from 'neko:assert';

import { connectWsPeer } from './helpers/scripted-ws-peer.js';

// Clients that ask for a WebSocket when the server was just closed don't get one.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.close();

        return new Response(null, { status: 503 });
    },
    websocket: {},
});
const answers = await Promise.all(Array.from({ length: 4 }, () => connectWsPeer(server.port).then(
    () => 'connected',
    error => error.message,
)));

assert.eq(answers.toSorted(), [
    'HTTP/1.1 503 Service Unavailable',
    ...Array(3).fill('the connection ended after \'\''),
]);
await server.close();
