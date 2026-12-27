// An uncaught error cancels a socket write that is still pending, but the code awaiting
// it doesn't run: it could call tjs.exit(0), or start work that teardown would leak.
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'uncaught-error-canceled-write.js')
];
const proc = tjs.spawn(args, { stdout: 'pipe', stderr: 'pipe' });
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(status.term_signal, null, 'is not killed by a signal');
assert.eq(status.exit_status, 1, 'exits with an error');
assert.ok(/uncaught-with-write/.test(stderr), 'dumps the error to stderr');
assert.eq(stdout, '', 'the code awaiting the write does not run');
