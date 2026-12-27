// An uncaught error is reported even if another callback catches an unrelated
// exception before the loop has stopped.
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'uncaught-error-then-catch.js')
];
const proc = tjs.spawn(args, { stdout: 'ignore', stderr: 'pipe' });
const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

assert.eq(status.exit_status, 1, 'exits with an error');
assert.eq(status.term_signal, null, 'is not killed by a signal');
assert.ok(/uncaught-then-catch/.test(stderr), 'dumps the error to stderr');
