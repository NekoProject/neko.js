// An unhandled rejection stops the program before the next timer runs, even if both
// are due in the same loop iteration: that timer could call tjs.exit(0) and hide it.
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'unhandled-rejection-next-timer.js')
];
const proc = tjs.spawn(args, { stdout: 'pipe', stderr: 'pipe' });
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(status.exit_status, 1, 'exits with an error');
assert.ok(/async-timer-throws/.test(stderr), 'dumps the error to stderr');
assert.eq(stdout, '', 'the second timer does not run');
