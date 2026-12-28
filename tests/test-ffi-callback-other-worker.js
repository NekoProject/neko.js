import assert from 'neko:assert';
import path from 'neko:path';

// Workers are threads, so a JSCallback belongs to the one that made it.
const proc = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'ffi-callback-worker-main.js') ], {
    stdout: 'pipe',
    stderr: 'pipe',
});
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(status.exit_status, 0, stderr);
assert.eq(JSON.parse(stdout), { main: 0, worker: 42 });
assert.ok(stderr.includes('a JSCallback can only be called on the thread that created it'), stderr);
