import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';


// The module loader fetches https imports over an lws context of its own.
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: () => new Response('export default "hello";', { headers: { 'content-type': 'text/javascript' } }),
});

try {
    const code = `import('https://127.0.0.1:${server.port}/mod.js').then(m => console.log(m.default));`;
    const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', code ], {
        env: { NODE_EXTRA_CA_CERTS: path.join(import.meta.dirname, 'fixtures', 'ca.pem') },
    });

    assert.eq(stdout, 'hello', `the import succeeds: ${stderr}`);
} finally {
    await server.close();
}
