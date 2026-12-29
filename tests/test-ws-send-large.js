import assert from 'neko:assert';

import { checkMessages, sendMessages } from './helpers/large-messages.js';

// A client sends messages of more than 2 MB, the most that libwebsockets keeps for a socket that
// doesn't take them.

const received = [];
const closed = Promise.withResolvers();
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        message(ws, data) {
            received.push(data);
        },
        close(ws, code, reason) {
            closed.resolve([ code, reason ]);
        },
    },
});

try {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`);

    ws.onopen = () => {
        sendMessages(data => ws.send(data));
        ws.close(4001, 'done');
    };

    assert.eq(await closed.promise, [ 4001, 'done' ]);
    await checkMessages(received);
} finally {
    await server.close();
}
