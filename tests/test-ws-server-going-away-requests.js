import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';
import { CLOSE, connectWsPeer } from './helpers/scripted-ws-peer.js';

// While server.close() waits for the client of a WebSocket, requests are cut off at once and nobody can connect.

const { signal, done } = deadline(4000);
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        if (server.upgrade(req)) {
            return;
        }

        return new Response(new ReadableStream({
            start(controller) {
                controller.enqueue(new TextEncoder().encode('first'));
            },
        }));
    },
    websocket: {},
});
const url = `http://127.0.0.1:${server.port}/`;
const peer = await connectWsPeer(server.port);
const response = await fetch(url, { signal });
const closed = server.close();

assert.eq(await response.text().then(() => 'complete', error => error.name), 'TypeError', 'the response is cut off');
assert.eq(await fetch(url, { signal }).then(() => 'answered', error => error.name), 'TypeError', 'nobody listens');

const { opcode, payload } = await peer.next();

assert.eq(opcode, CLOSE);
await peer.send(CLOSE, payload);
await peer.end();
await closed;
peer.close();
done();
