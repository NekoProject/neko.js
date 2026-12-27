// Handling the promise in an 'unhandledrejection' listener is not enough to keep
// the program running: only preventDefault() does that.
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'unhandled-rejection-listener-handles-not-prevented.js')
];
const proc = tjs.spawn(args, { stdout: 'ignore', stderr: 'pipe' });
const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

assert.eq(status.exit_status, 1, 'exits with an error');
assert.eq(status.term_signal, null, 'is not killed by a signal');
assert.ok(/not-prevented/.test(stderr), 'dumps the error to stderr');
