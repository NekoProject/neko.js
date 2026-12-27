// `throw undefined` is an uncaught error like any other.
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'uncaught-error-undefined.js')
];
const proc = tjs.spawn(args, { stdout: 'ignore', stderr: 'pipe' });
const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

assert.eq(status.exit_status, 1, 'exits with an error');
assert.eq(stderr.trim(), 'undefined', 'dumps the value to stderr');
