import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';
import { createWsPeerServer } from './helpers/scripted-ws-peer.js';

// Over TLS too, a server that breaks the protocol is told why, and then the connection ends at once. The
// program doesn't go on running for it.

const answers = [];
const server = await createWsPeerServer(async peer => {
    const { payload } = await peer.next();

    await peer.write(payload);
    answers.push(...await peer.rest());
}, { cert, key });

try {
    const start = performance.now();
    const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
        for (const bytes of [ [ 0x8f, 0 ], [ 0x88, 1, 3 ] ]) {
            const ws = new WebSocket('${server.url}');

            ws.onopen = () => ws.send(new Uint8Array(bytes));
            ws.onmessage = ({ data }) => console.log('message', data);
            ws.onerror = () => console.log('error');
            await new Promise(resolve => ws.onclose = ({ code }) => resolve(console.log(code)));
        }
    ` ], { env: { NEKO_CA_BUNDLE: path.join(import.meta.dirname, 'fixtures', 'ca.pem') } });
    const seconds = (performance.now() - start) / 1000;

    assert.eq(stdout.split(/\r?\n/), [ 'error', '1006', 'error', '1006' ], stderr);
    assert.ok(seconds < 10, `took ${seconds} s`);
    assert.eq(answers, [ { code: 1002, reason: 'bad opc' }, { code: 1002, reason: 'bad status' } ]);
} finally {
    server.close();
}
