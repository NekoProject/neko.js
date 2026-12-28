import assert from 'neko:assert';
import path from 'neko:path';

// The function of a JSCallback can only run on the thread that created it. If C calls it
// on another one, stderr says so, C gets a zero, and the program goes on.
const proc = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'ffi-callback-thread.js') ], {
    stdout: 'pipe',
    stderr: 'pipe',
});
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(status.exit_status, 0, stderr);
assert.eq(JSON.parse(stdout), { total: 0, busyTotal: 0, intact: true, ran: 0, own: 42 });

// Once for each of the two callbacks, not for each call.
assert.eq(stderr.match(/a JSCallback can only be called on the thread that created it/g)?.length, 2, stderr);
