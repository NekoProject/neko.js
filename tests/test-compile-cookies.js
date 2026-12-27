import assert from 'neko:assert';
import path from 'neko:path';

import { compileHelper, runProgram } from './helpers/run-program.js';


// A program made with `neko compile` keeps cookies in memory: it sends them
// back while it runs, and the next run starts without them.
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-compile-cookies-XXXXXX'));
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: req => new Response(req.headers.get('cookie') ?? 'none', {
        headers: { 'set-cookie': 'a=b; Path=/; Max-Age=3600' },
    }),
});

try {
    const exePath = await compileHelper('fetch-credentials-twice', tmpDir);
    const home = path.join(tmpDir, 'home');

    // The jar would be here, so its directory must exist for the check to mean anything.
    await neko.makeDir(home);

    for (let run = 1; run <= 2; run++) {
        const { stdout, stderr } = await runProgram(exePath, {
            env: { NEKO_HOME: home, FETCH_URL: `http://127.0.0.1:${server.port}/` },
        });

        assert.eq(stdout, 'none a=b', `cookies in run ${run}: ${stderr}`);
    }
} finally {
    await server.close();
    await neko.remove(tmpDir, { recursive: true });
}
