// Windows doesn't delete the executable of a running program. Every directory above it used to be gone
// through twice for that, so with this many levels remove() did not finish within the time of a test.
import assert from 'neko:assert';
import path from 'neko:path';

if (navigator.userAgentData.platform === 'Windows') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-remove-XXXXXX'));

    try {
        const deepest = path.join(dir, ...Array(20).fill('d'));
        const program = path.join(deepest, 'program.exe');

        await neko.makeDir(deepest, { recursive: true });
        await neko.copyFile(neko.exePath, program);

        const proc = neko.spawn([ program, 'eval', 'console.log("ready"); setInterval(() => {}, 1000)' ], {
            stdout: 'pipe'
        });

        try {
            await proc.stdout.getReader().read();
            assert.eq(await neko.remove(dir).then(() => 'removed', e => e.code), 'EPERM', 'a running program stays');
            assert.ok((await neko.stat(program)).isFile, 'the program is still there');
        } finally {
            proc.kill('SIGKILL');
            await proc.wait();
        }
    } finally {
        await neko.remove(dir);
    }

    assert.eq(await neko.stat(dir).then(() => 'exists', e => e.code), 'ENOENT', 'deleted once the program has ended');
}
