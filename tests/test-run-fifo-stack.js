import assert from 'neko:assert';
import path from 'neko:path';


const code = 'try { null.x } catch (e) { console.log(e.stack) }';

if (navigator.userAgentData.platform !== 'Windows') {
    const dir = await neko.makeTempDir('test-run-fifo-XXXXXX');

    try {
        const fifo = path.join(dir, 'fifo');
        const script = 'mkfifo "$1" && { printf %s "$2" > "$1" & exec "$0" run "$1"; }';
        const proc = neko.spawn([ 'sh', '-c', script, neko.exePath, fifo, code ], { stdout: 'pipe', stderr: 'pipe' });

        // Looking for a source map in the FIFO would wait for another writer.
        const timer = setTimeout(() => proc.kill('SIGKILL'), 10_000);
        const [ stdout, stderr, status ] = await Promise.all([ proc.stdout.text(), proc.stderr.text(), proc.wait() ]);

        clearTimeout(timer);
        assert.eq(status.term_signal, null, 'the program ends');
        assert.eq(status.exit_status, 0, stderr);
        assert.ok(stdout.includes(`${path.basename(dir)}/fifo:1:`), stdout);
    } finally {
        await neko.remove(dir);
    }
}
