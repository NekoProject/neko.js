import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { compileHelper, runProgram } from './helpers/run-program.js';


// A program made with `neko compile` has no --tls-ca, only the variables.
const caPath = path.join(import.meta.dirname, 'fixtures', 'ca.pem');
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-compile-ca-XXXXXX'));
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: () => new Response('hello'),
});

try {
    const exePath = await compileHelper('fetch-text', tmpDir);
    const env = { FETCH_URL: `https://127.0.0.1:${server.port}/` };

    for (const name of [ 'NEKO_CA_BUNDLE', 'TJS_CA_BUNDLE', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS', 'DENO_CERT' ]) {
        const { stdout, stderr } = await runProgram(exePath, { env: { ...env, [name]: caPath } });

        assert.eq(stdout, 'hello', `${name} is used: ${stderr}`);
    }

    const { status } = await runProgram(exePath, { env });

    assert.eq(status.exit_status, 1, 'the server is not trusted without them');
} finally {
    await server.close();
    await neko.remove(tmpDir, { recursive: true });
}
