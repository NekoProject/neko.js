import assert from 'neko:assert';
import path from 'neko:path';

import otherCa from './fixtures/other-ca.pem' with { type: 'text' };
import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';


// A CA bundle with a certificate that fails to parse is reported and ignored.
// It used to make every HTTPS request fail.
const badCert = '-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n';
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-ca-bad-XXXXXX'));
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: () => new Response('hello'),
});

try {
    const mixedPath = path.join(tmpDir, 'mixed.pem');
    const missingPath = path.join(tmpDir, 'missing.pem');

    await neko.writeFile(mixedPath, otherCa + badCert);

    for (const bundlePath of [ mixedPath, missingPath ]) {
        const { stdout, stderr } = await runProgram(
            [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'fetch-text.js') ],
            {
                env: {
                    NEKO_CA_BUNDLE: bundlePath,
                    NODE_EXTRA_CA_CERTS: path.join(import.meta.dirname, 'fixtures', 'ca.pem'),
                    FETCH_URL: `https://127.0.0.1:${server.port}/`,
                },
            }
        );

        assert.eq(stdout, 'hello', `HTTPS still works: ${stderr}`);
        assert.ok(stderr.startsWith(`warning: ignoring CA bundle (${bundlePath}): `), `reported: ${stderr}`);
    }
} finally {
    await server.close();
    await neko.remove(tmpDir, { recursive: true });
}
