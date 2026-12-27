import assert from 'neko:assert';
import path from 'neko:path';

import { compileHelper } from './helpers/run-program.js';


// A program made with `neko compile` leaves nothing in its user's home, not
// even a cookie that the CLI would save.
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-compile-home-XXXXXX'));
const server = neko.serve({
    port: 0,
    listenIp: '127.0.0.1',
    fetch: () => new Response('hello', { headers: { 'set-cookie': 'a=b; Path=/; Max-Age=3600' } }),
});

try {
    const exePath = await compileHelper('fetch-credentials-twice', tmpDir);
    const home = path.join(tmpDir, 'home');

    await neko.makeDir(home);

    const env = { ...neko.env, HOME: home, USERPROFILE: home, FETCH_URL: `http://127.0.0.1:${server.port}/` };

    delete env.NEKO_HOME;
    delete env.TJS_HOME;

    const proc = neko.spawn(exePath, { stdout: 'pipe', stderr: 'pipe', env });
    const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    assert.eq(status.exit_status, 0, `the program runs: ${stderr}`);
    assert.eq(stdout.trim(), 'hello hello', 'the requests succeed');

    const entries = [];

    for await (const { name } of await neko.readDir(home)) {
        entries.push(name);
    }

    assert.eq(entries.join(), '', 'the home directory stays empty');
} finally {
    await server.close();
    await neko.remove(tmpDir, { recursive: true });
}
