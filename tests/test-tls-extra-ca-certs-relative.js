import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';


// The file is only read on the first request. A relative path must still mean
// the directory the program was started in.
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: () => new Response('hello'),
});

try {
    const code = `
        neko.chdir('..');
        fetch('https://127.0.0.1:${server.port}/').then(r => r.text()).then(console.log);
    `;
    const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', code ], {
        cwd: path.join(import.meta.dirname, 'fixtures'),
        env: { NODE_EXTRA_CA_CERTS: 'ca.pem' },
    });

    assert.eq(stdout, 'hello', `the file is found: ${stderr}`);
} finally {
    await server.close();
}
