import assert from 'neko:assert';
import path from 'neko:path';

// withCredentials set between open() and send() decides whether the request sends cookies and
// keeps those of its responses. In a child process with a cookie jar of its own.

const home = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-cookie-jar-XXXXXX'));

try {
    const args = [
        neko.exePath,
        'run',
        path.join(import.meta.dirname, 'helpers', 'xhr-credentials-set-after-open.js'),
    ];
    const proc = neko.spawn(args, {
        stdout: 'ignore',
        stderr: 'pipe',
        env: { ...neko.env, NEKO_HOME: home },
    });
    const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

    assert.eq(status.exit_status, 0, `child exited non-zero: ${stderr}`);
} finally {
    await neko.remove(home, { recursive: true });
}
