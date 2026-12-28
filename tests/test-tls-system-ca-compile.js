import assert from 'neko:assert';
import path from 'neko:path';

import { compileHelper, runProgram } from './helpers/run-program.js';
import { UNTRUSTED, withServer } from './helpers/system-ca.js';


// A program made with `neko compile` trusts the CAs installed in the system too.
await withServer('trusted', async server => {
    const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-compile-system-ca-XXXXXX'));

    try {
        const exePath = await compileHelper('fetch-text', tmpDir);
        const FETCH_URL = `https://127.0.0.1:${server.port}/`;
        const { stdout, stderr } = await runProgram(exePath, { env: { FETCH_URL } });

        assert.eq(stdout, 'hello', `trusted: ${stderr}`);

        const disabled = await runProgram(exePath, { env: { FETCH_URL, NODE_USE_SYSTEM_CA: '0' } });

        assert.eq(disabled.status.exit_status, 1, 'not trusted with NODE_USE_SYSTEM_CA=0');
        assert.ok(disabled.stderr.includes(UNTRUSTED), `the issuer is the reason: ${disabled.stderr}`);
    } finally {
        await neko.remove(tmpDir, { recursive: true });
    }
});
