import assert from 'neko:assert';
import path from 'neko:path';

import ca from './fixtures/ca.pem' with { type: 'text' };
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';


// Certificates in NODE_EXTRA_CA_CERTS that can't be used are reported and
// don't affect the others.
const badCert = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n';
const caPath = path.join(import.meta.dirname, 'fixtures', 'ca.pem');
const keyPath = path.join(import.meta.dirname, 'fixtures', 'ca-key.pem');
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-extra-ca-bad-XXXXXX'));
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: () => new Response('hello'),
});

try {
    const args = [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'fetch-text.js') ];
    const FETCH_URL = `https://127.0.0.1:${server.port}/`;
    const mixedPath = path.join(tmpDir, 'mixed.pem');
    const missingPath = path.join(tmpDir, 'missing.pem');

    await neko.writeFile(mixedPath, badCert + ca);

    const cases = [
        [ { NODE_EXTRA_CA_CERTS: mixedPath }, `NODE_EXTRA_CA_CERTS (${mixedPath}): skipped 1 certificate(s)` ],
        [ { NODE_EXTRA_CA_CERTS: missingPath, DENO_CERT: caPath }, `ignoring NODE_EXTRA_CA_CERTS (${missingPath}): ` ],
        [ { NODE_EXTRA_CA_CERTS: keyPath, DENO_CERT: caPath }, `ignoring NODE_EXTRA_CA_CERTS (${keyPath}): ` ],
    ];

    for (const [ env, warning ] of cases) {
        const { stdout, stderr } = await runProgram(args, { env: { ...env, FETCH_URL } });

        assert.eq(stdout, 'hello', `trusted with ${JSON.stringify(env)}: ${stderr}`);
        assert.ok(stderr.startsWith(`warning: ${warning}`), `"${warning}" is reported: ${stderr}`);
    }
} finally {
    await server.close();
    await neko.remove(tmpDir, { recursive: true });
}
