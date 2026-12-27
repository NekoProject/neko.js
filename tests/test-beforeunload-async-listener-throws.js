// An error thrown by an async 'beforeunload' listener is reported, although nothing
// is left to run after it.
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'beforeunload-async-listener-throws.js')
];
const proc = tjs.spawn(args, { stdout: 'pipe', stderr: 'pipe' });
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(status.exit_status, 1, 'exits with an error');
assert.ok(/bu-async-throws/.test(stderr), 'dumps the error to stderr');
assert.eq(stdout, 'beforeunload\n', 'the event fires once');
