// A cookie whose Expires is no date is a session cookie. A program made with
// `neko compile`, which has its cookies in memory, did not send it back.

import assert from 'neko:assert';
import path from 'neko:path';

import { compileHelper, runProgram } from './helpers/run-program.js';

const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-compile-expires-XXXXXX'));
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response(req.headers.get('cookie') ?? 'none', {
        headers: { 'set-cookie': 'a=b; Path=/; Expires=soon' },
    }),
});

try {
    const exePath = await compileHelper('fetch-credentials-twice', tmpDir);
    const { stdout, stderr } = await runProgram(exePath, {
        env: { FETCH_URL: `http://127.0.0.1:${server.port}/` },
    });

    assert.eq(stdout, 'none a=b', stderr);
} finally {
    await server.close();
    await neko.remove(tmpDir, { recursive: true });
}
