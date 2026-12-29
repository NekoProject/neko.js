import assert from 'neko:assert';

import { CLOSE, connectWsPeer, parseClose } from './helpers/scripted-ws-peer.js';

// A handler that closes the server: its own client gets a Close frame too.

async function run({ fetch, open }) {
    const events = [];
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        fetch(req, { server }) {
            return fetch(req, server);
        },
        websocket: {
            open(ws) {
                open(ws, server);
            },
            close(ws, code) {
                events.push(`close ${code}`);
            },
        },
    });

    try {
        const peer = await connectWsPeer(server.port);

        for (let frame; (frame = await peer.next());) {
            if (frame.opcode === CLOSE) {
                events.push(parseClose(frame));
                await peer.send(CLOSE, frame.payload);
            } else {
                events.push(new TextDecoder().decode(frame.payload));
            }
        }

        peer.close();
    } catch (error) {
        events.push(error.message);
    }

    await server.close();

    return events;
}

const expected = [ 'hello', { code: 1001, reason: '' }, 'close 1001' ];

assert.eq(await run({
    fetch: (req, server) => void server.upgrade(req),
    open(ws, server) {
        ws.sendText('hello');
        server.close();
    },
}), expected, 'open()');

assert.eq(await run({
    fetch(req, server) {
        server.upgrade(req);
        server.close();
    },
    open: ws => ws.sendText('hello'),
}), expected, 'fetch(), after upgrade()');

assert.eq(await run({
    fetch(req, server) {
        server.close();

        return new Response(null, { status: server.upgrade(req) ? 500 : 503 });
    },
}), [ 'HTTP/1.1 503 Service Unavailable' ], 'fetch(), before upgrade()');
