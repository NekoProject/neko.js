import assert from 'neko:assert';

import { CLOSE, closePayload, connectWsPeer } from './helpers/scripted-ws-peer.js';

// The close handler of neko.serve gets the code of the client's Close frame, or 1006 without one.

let onOpen;
let onClose;
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch(req, { server }) {
        server.upgrade(req);
    },
    websocket: {
        open(ws) {
            onOpen(ws);
        },
        close(ws, code, reason) {
            onClose([ code, reason ]);
        },
    },
});

async function run(client, open = () => {}) {
    const { promise, resolve } = Promise.withResolvers();

    onOpen = open;
    onClose = resolve;

    const peer = await connectWsPeer(server.port);

    await client(peer);

    const result = await promise;

    peer.close();

    return result;
}

try {
    assert.eq(await run(peer => peer.send(CLOSE, closePayload(4001, 'bye é'))), [ 4001, 'bye é' ], 'a code');
    assert.eq(await run(peer => peer.send(CLOSE)), [ 1005, '' ], 'no code');
    assert.eq(await run(peer => peer.close()), [ 1006, '' ], 'no Close frame');
    assert.eq(await run(peer => peer.send(15)), [ 1006, '' ], 'a frame that does not exist');

    const close = ws => ws.close(4001, 'server');

    assert.eq(await run(async peer => peer.send(CLOSE, (await peer.next()).payload), close), [ 4001, 'server' ],
        'answered with the same');
    assert.eq(await run(async peer => {
        await peer.next();
        await peer.send(CLOSE, closePayload(1001, 'client'));
    }, close), [ 1001, 'client' ], 'answered with another code');
    assert.eq(await run(async peer => {
        await peer.next();
        peer.close();
    }, close), [ 1006, '' ], 'not answered');
} finally {
    await server.close();
}
