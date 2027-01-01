import assert from 'neko:assert';
import path from 'neko:path';

// Another process that changes the cookie jar has it locked meanwhile. A
// request needs no lock to read the cookies: it is sent with all of them.

const home = await neko.makeTempDir('neko-cookie-jar-XXXXXX');

try {
    const jar = [ 'a', 'b', 'c' ].map(name => [ '127.0.0.1', 'FALSE', '/', 'FALSE', 4102444800, name, '1' ].join('\t'));

    await neko.writeFile(path.join(home, 'cookies.txt'), `# Netscape HTTP Cookie File\n${jar.join('\n')}\n`);
    // Locked for the whole run: lws only ignores a lock that is older than 30 s.
    await neko.writeFile(path.join(home, 'cookies.txt.LCK'), '');

    const proc = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'cookie-jar-send.js') ], {
        env: { ...neko.env, NEKO_HOME: home },
        stdout: 'pipe',
        stderr: 'pipe',
    });
    const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    assert.eq(status.exit_status, 0, `child exited non-zero: ${stderr}`);
    assert.eq(stdout.trim().split('; ').sort(), [ 'a=1', 'b=1', 'c=1' ]);

    // It was locked until the end.
    await neko.stat(path.join(home, 'cookies.txt.LCK'));
} finally {
    await neko.remove(home);
}
