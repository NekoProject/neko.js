import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { deadline } from './helpers/deadline.js';
import { runProgram } from './helpers/run-program.js';

// Leaving the scope of `await using` closes the server like close(), and it's the same over TLS.

const { promise: opened, resolve } = Promise.withResolvers();
const { signal, done } = deadline(20_000);
let client;

{
    await using server = neko.serve({
        port: 0,
        listenIp: '127.0.0.1',
        tls: { cert, key },
        fetch(req, { server }) {
            server.upgrade(req);
        },
        websocket: {
            open(ws) {
                ws.sendText('hello');
                resolve();
            },
        },
    });
    const code = `const ws = new WebSocket('wss://127.0.0.1:${server.port}/');
        ws.onmessage = event => console.log(event.data);
        ws.onclose = event => console.log(event.code, event.wasClean);`;

    client = runProgram([ neko.exePath, 'eval', code ], {
        env: { NEKO_CA_BUNDLE: path.join(import.meta.dirname, 'fixtures', 'ca.pem') },
    });

    await Promise.race([ opened, new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))) ]);
}

assert.eq((await client).stdout, 'hello\n1001 true');
done();
