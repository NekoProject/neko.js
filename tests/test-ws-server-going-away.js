import assert from 'neko:assert';

import { CLOSE, TEXT, connectWsPeer, parseClose } from './helpers/scripted-ws-peer.js';

// server.close() sends the client of a WebSocket the messages so far and a Close frame, waits for the answer,
// and has the close handler called before it is done.

async function run(act, answer) {
    const events = [];
    let ws;
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        fetch(req, { server }) {
            server.upgrade(req);
        },
        websocket: {
            open(socket) {
                ws = socket;
            },
            close(socket, code, reason) {
                events.push(`close ${code} ${reason}`);
            },
        },
    });
    const peer = await connectWsPeer(server.port);

    act(ws);

    const closed = server.close().then(() => events.push('server closed'));

    ws.sendText('too late');
    ws.close(4002, 'too late');

    let frame = await peer.next();

    for (; frame?.opcode === TEXT; frame = await peer.next()) {
        events.push(new TextDecoder().decode(frame.payload));
    }

    events.push(parseClose(frame));
    await new Promise(resolve => setTimeout(resolve, 100));
    events.push('answer');
    await peer.send(CLOSE, answer ?? frame.payload);
    await peer.end();
    await closed;
    assert.eq(await peer.next(), null, 'the connection ended');
    peer.close();

    return events;
}

assert.eq(await run(() => {}), [ { code: 1001, reason: '' }, 'answer', 'close 1001 ', 'server closed' ]);
assert.eq(await run(ws => {
    ws.sendText('a');
    ws.sendText('b');
}), [ 'a', 'b', { code: 1001, reason: '' }, 'answer', 'close 1001 ', 'server closed' ]);
// The handshake that is under way goes on.
assert.eq(await run(ws => ws.close(4001, 'bye')),
    [ { code: 4001, reason: 'bye' }, 'answer', 'close 4001 bye', 'server closed' ]);
