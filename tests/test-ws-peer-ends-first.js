import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';
import { CLOSE, TEXT, closePayload, createWsPeerServer } from './helpers/scripted-ws-peer.js';

// A slow peer still gets all messages when something comes from it after its Close frame, which the client
// doesn't read any more: over TLS that it ends its side, without TLS another frame. Also when the client had
// sent a Close frame of its own, which the peer has yet to read.

async function run(tls, size, act, codes) {
    const received = Promise.withResolvers();
    const server = await createWsPeerServer(async peer => {
        if (codes.includes(4002)) {
            await new Promise(resolve => setTimeout(resolve, 200));
        }

        await peer.send(CLOSE, closePayload(4001));
        // Else it can come together with the Close frame, and is read.
        await new Promise(resolve => setTimeout(resolve, 50));
        await (tls ? peer.end() : peer.send(TEXT, [ 0x61 ]));
        await peer.readSlowly(1, 1_500_000);
        received.resolve(await peer.rest());
    }, tls);

    try {
        const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
            const ws = new WebSocket('${server.url}');

            ws.onopen = () => {
                ws.send('first');
                ws.send(new Uint8Array(${size}));
                ws.send('last');
                ${act}
            };
            ws.onerror = event => console.log(event.message);
            ws.onclose = ({ code, wasClean }) => console.log(code, wasClean);
        ` ], { env: { NEKO_CA_BUNDLE: path.join(import.meta.dirname, 'fixtures', 'ca.pem') } });

        assert.eq(stdout, '4001 true', stderr);

        const messages = await received.promise;

        assert.ok(codes.includes(messages.pop().code), 'a Close frame is the last');
        assert.eq(messages.map(message => message.byteLength ?? message), [ 'first', size, 'last' ]);
    } finally {
        server.close();
    }
}

await Promise.all([ undefined, { cert, key } ].flatMap(tls => [
    run(tls, 2_000_000, '', [ 4001 ]),
    // Where the socket doesn't take that much at once, the peer's Close frame comes first after all.
    run(tls, 1_000_000, 'ws.close(4002);', [ 4001, 4002 ]),
]));
