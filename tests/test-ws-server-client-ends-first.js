import assert from 'neko:assert';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { CLOSE, TEXT, closePayload, connectWsPeer } from './helpers/scripted-ws-peer.js';

// A slow client still gets all messages of neko.serve when something comes from it after its Close frame, which
// the server doesn't read any more: over TLS that it ends its side, without TLS another frame.

const SIZE = 2_000_000;

async function run(tls) {
    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls,
        fetch(req, { server }) {
            server.upgrade(req);
        },
        websocket: {
            open(ws) {
                ws.sendText('first');
                ws.sendBinary(new Uint8Array(SIZE));
                ws.sendText('last');
            },
        },
    });
    const peer = await connectWsPeer(server.port, { tls: Boolean(tls) });

    await peer.send(CLOSE, closePayload(4001));
    // Else it can come together with the Close frame, and is read.
    await new Promise(resolve => setTimeout(resolve, 50));
    await (tls ? peer.end() : peer.send(TEXT, [ 0x61 ]));
    await peer.readSlowly(1, 1_500_000);

    const messages = await peer.rest();

    peer.close();
    assert.eq(messages.map(message => message.byteLength ?? message),
        [ 'first', SIZE, 'last', { code: 4001, reason: '' } ]);
}

await Promise.all([ run(), run({ cert, key }) ]);
