// A worker dumps its uncaught error to stderr even if another callback catches an
// unrelated exception before the worker's loop has stopped.
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'worker-uncaught-error-then-catch.js')
];
const proc = tjs.spawn(args, { stdout: 'ignore', stderr: 'pipe' });
const [ , stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

assert.ok(/worker-uncaught-then-catch/.test(stderr), 'dumps the error to stderr');
