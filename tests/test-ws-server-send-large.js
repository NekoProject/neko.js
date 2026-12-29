import assert from 'neko:assert';

import { checkMessages, sendMessages } from './helpers/large-messages.js';

// neko.serve sends messages of more than 2 MB, the most that libwebsockets keeps for a socket that
// doesn't take them.

const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        open(ws) {
            sendMessages(data => typeof data === 'string' ? ws.sendText(data) : ws.sendBinary(data));
            ws.close(4001, 'done');
        },
    },
});

try {
    const received = [];
    const closed = Promise.withResolvers();
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/`);

    ws.binaryType = 'arraybuffer';
    ws.onmessage = ({ data }) => received.push(data);
    ws.onclose = ({ code, reason }) => closed.resolve([ code, reason ]);

    assert.eq(await closed.promise, [ 4001, 'done' ]);
    await checkMessages(received);
} finally {
    await server.close();
}
