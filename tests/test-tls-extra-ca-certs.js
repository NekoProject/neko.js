import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';


// NODE_EXTRA_CA_CERTS and DENO_CERT add to the CA bundle instead of replacing
// it. The server's certificate is signed by ca.pem.
const caPath = path.join(import.meta.dirname, 'fixtures', 'ca.pem');
const otherCaPath = path.join(import.meta.dirname, 'fixtures', 'other-ca.pem');
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: () => new Response('hello'),
});

const cases = [
    { NODE_EXTRA_CA_CERTS: caPath },
    { DENO_CERT: caPath },
    { NODE_EXTRA_CA_CERTS: caPath, DENO_CERT: otherCaPath },
    { NODE_EXTRA_CA_CERTS: otherCaPath, DENO_CERT: caPath },
    { NODE_EXTRA_CA_CERTS: caPath, NEKO_CA_BUNDLE: otherCaPath },
    { NODE_EXTRA_CA_CERTS: otherCaPath, NEKO_CA_BUNDLE: caPath },
];

try {
    const args = [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'fetch-text.js') ];
    const FETCH_URL = `https://127.0.0.1:${server.port}/`;

    for (const env of cases) {
        const { stdout, stderr } = await runProgram(args, { env: { ...env, FETCH_URL } });

        assert.eq(stdout, 'hello', `trusted with ${JSON.stringify(env)}: ${stderr}`);
        assert.eq(stderr, '', 'no warnings');
    }

    const { status } = await runProgram(args, { env: { NODE_EXTRA_CA_CERTS: otherCaPath, FETCH_URL } });

    assert.eq(status.exit_status, 1, 'not trusted with another CA only');
} finally {
    await server.close();
}
