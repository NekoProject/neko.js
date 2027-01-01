import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { CLOSE, closePayload, connectWsPeer } from './helpers/scripted-ws-peer.js';

// The system takes this 1 MB and the Close frame at once, but the client needs longer than 15 seconds
// to read as far as that frame. neko.serve has to wait for its answer.

// On Windows neko can't tell how much the client has read, so the 15 seconds are all it gets. On macOS the
// client's system sometimes takes all of it at once, and then nothing shows that the client is slow.
if ([ 'Windows', 'macOS' ].includes(navigator.userAgentData.platform)) {
    neko.exit(0);
}

const SIZE = 1024 * 1024;

async function closeCode(tls) {
    const { promise, resolve } = Promise.withResolvers();
    const server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls,
        fetch(req, { server }) {
            server.upgrade(req);
        },
        websocket: {
            open(ws) {
                ws.sendBinary(new Uint8Array(SIZE));
                ws.close(4001);
            },
            close(ws, code) {
                resolve(code);
            },
        },
    });

    try {
        const peer = await connectWsPeer(server.port, { tls: !!tls });

        await peer.readSlowly(17, 40_000);

        let size = 0;
        let frame;

        while ((frame = await peer.next()) && frame.opcode !== CLOSE) {
            size += frame.payload.length;
        }

        assert.eq(size, SIZE);
        await peer.send(CLOSE, closePayload(4001)).catch(() => {});
        await peer.next();
        peer.close();

        return await promise;
    } finally {
        await server.close();
    }
}

assert.eq(await Promise.all([ closeCode(), closeCode({ cert, key }) ]), [ 4001, 4001 ]);
