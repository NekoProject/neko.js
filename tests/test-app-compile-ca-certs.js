import assert from 'neko:assert';
import path from 'neko:path';

import cert from './fixtures/server-cert.pem' with { type: 'text' };
import key from './fixtures/server-key.pem' with { type: 'text' };
import { runProgram } from './helpers/run-program.js';


// A compiled app package has no --tls-ca, only the variables.
const caPath = path.join(import.meta.dirname, 'fixtures', 'ca.pem');
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-app-ca-XXXXXX'));
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    tls: { cert, key },
    fetch: () => new Response('hello'),
});

try {
    const init = await runProgram([ neko.exePath, 'app', 'init' ], { cwd: tmpDir });

    assert.eq(init.status.exit_status, 0, `app init succeeds: ${init.stderr}`);

    await neko.copyFile(
        path.join(import.meta.dirname, 'helpers', 'fetch-text.js'),
        path.join(tmpDir, 'app', 'src', 'main.js')
    );

    const compile = await runProgram([ neko.exePath, 'app', 'compile', 'myapp' ], { cwd: tmpDir });

    assert.eq(compile.status.exit_status, 0, `app compile succeeds: ${compile.stderr}`);

    const exePath = path.join(tmpDir, navigator.userAgentData.platform === 'Windows' ? 'myapp.exe' : 'myapp');
    const env = { NEKO_HOME: path.join(tmpDir, 'home'), FETCH_URL: `https://127.0.0.1:${server.port}/` };

    for (const name of [ 'NEKO_CA_BUNDLE', 'NODE_EXTRA_CA_CERTS' ]) {
        const { stdout, stderr } = await runProgram(exePath, { env: { ...env, [name]: caPath } });

        assert.eq(stdout, 'hello', `${name} is used: ${stderr}`);
    }
} finally {
    await server.close();
    await neko.remove(tmpDir, { recursive: true });
}
