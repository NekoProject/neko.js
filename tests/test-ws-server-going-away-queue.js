import assert from 'neko:assert';

import { checkMessages, sendMessages } from './helpers/large-messages.js';
import { CLOSE, closePayload, connectWsPeer } from './helpers/scripted-ws-peer.js';

// Messages that were sent before server.close() still arrive: when a large one is half sent, and when the
// client closes first.

function createServer() {
    const opened = Promise.withResolvers();
    const closed = [];
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        fetch(req, { server }) {
            server.upgrade(req);
        },
        websocket: {
            open: opened.resolve,
            close(ws, code) {
                closed.push(code, ws.bufferedAmount);
            },
        },
    });

    return { server, opened: opened.promise, closed };
}

{
    const { server, opened, closed } = createServer();
    const client = new WebSocket(`ws://127.0.0.1:${server.port}/`);
    const messages = [];

    client.binaryType = 'arraybuffer';
    client.onmessage = ({ data }) => {
        messages.push(data);
        server.close();
    };
    const ws = await opened;

    sendMessages(data => typeof data === 'string' ? ws.sendText(data) : ws.sendBinary(data));

    const { code, wasClean } = await new Promise(resolve => {
        client.onclose = resolve;
    });

    await checkMessages(messages);
    assert.eq([ code, wasClean ], [ 1001, true ]);
    await server.close();
    assert.eq(closed, [ 1001, 0 ]);
}

{
    const { server, opened, closed } = createServer();
    const peer = await connectWsPeer(server.port);
    const ws = await opened;
    const messages = Array.from({ length: 20 }, (_, i) => `message ${i}`);

    messages.forEach(message => ws.sendText(message));
    server.close();
    await peer.send(CLOSE, closePayload(4001, 'bye'));
    assert.eq(await peer.rest(), [ ...messages, { code: 4001, reason: 'bye' } ]);
    peer.close();
    await server.close();
    assert.eq(closed, [ 4001, 0 ]);
}
