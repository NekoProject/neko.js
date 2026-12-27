// No JS runs after an uncaught error, not even callbacks that are already due:
// one of them could call tjs.exit(0) and hide the error.
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'uncaught-error-stops-callbacks.js')
];
const proc = tjs.spawn(args, { stdout: 'pipe', stderr: 'pipe' });
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(status.exit_status, 1, 'exits with an error');
assert.ok(/uncaught-stops-callbacks/.test(stderr), 'dumps the error to stderr');
assert.eq(stdout, '', 'no microtask or timer runs after the error');
