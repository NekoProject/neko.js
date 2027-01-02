import assert from 'neko:assert';
import path from 'neko:path';

// Cookies are stored in NEKO_HOME also if its path has characters that the code
// page of a Windows system doesn't have: the next program sends them.

const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-cookie-jar-XXXXXX'));
const home = path.join(tmpDir, 'Jörg 中文 🍪');

async function run(helper, env = {}) {
    const proc = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', helper) ], {
        env: { ...neko.env, NEKO_HOME: home, ...env },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    assert.eq(status.exit_status, 0, `${helper} exited non-zero: ${stderr}`);

    return stdout.trim();
}

try {
    await run('cookie-expires.js', { COOKIES: JSON.stringify([ 'a=1; Path=/; Max-Age=86400' ]) });
    assert.eq(await run('cookie-jar-send.js'), 'a=1', 'the next program sends the cookie');

    const names = [];

    for await (const { name } of await neko.readDir(home)) {
        names.push(name);
    }

    assert.eq(names.filter(name => name.startsWith('cookies.txt')), [ 'cookies.txt' ], 'no lock or temporary file is left');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
