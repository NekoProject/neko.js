import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';


// neko.connect('tls') trusts the same certificates as fetch when it gets no
// `ca` option. The server's certificate is signed by ca.pem.
const caPath = path.join(import.meta.dirname, 'fixtures', 'ca.pem');
const otherCaPath = path.join(import.meta.dirname, 'fixtures', 'other-ca.pem');
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: () => new Response('hello'),
});

function connect(args, env) {
    return runProgram(
        [ neko.exePath, ...args, 'run', path.join(import.meta.dirname, 'helpers', 'tls-connect.js') ],
        { env: { ...env, TLS_PORT: String(server.port) } }
    );
}

const trusted = [
    [ [ '--tls-ca', caPath ], {} ],
    [ [], { NEKO_CA_BUNDLE: caPath } ],
    [ [], { SSL_CERT_FILE: caPath } ],
    [ [], { NODE_EXTRA_CA_CERTS: caPath } ],
    [ [], { NODE_EXTRA_CA_CERTS: caPath, NEKO_CA_BUNDLE: otherCaPath } ],
];

const untrusted = [
    [ [], {} ],
    [ [ '--tls-ca', otherCaPath ], {} ],
];

try {
    for (const [ args, env ] of trusted) {
        const { stdout, stderr } = await connect(args, env);

        assert.eq(stdout, 'connected', `trusted with ${JSON.stringify([ args, env ])}: ${stderr}`);
        assert.eq(stderr, '', 'no warnings');
    }

    for (const [ args, env ] of untrusted) {
        const { status, stderr } = await connect(args, env);

        assert.eq(status.exit_status, 1, `not trusted with ${JSON.stringify([ args, env ])}`);
        assert.ok(stderr.includes('Certificate verification failed'), `the certificate is the reason: ${stderr}`);
    }
} finally {
    await server.close();
}
