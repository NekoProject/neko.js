// After an uncaught error the program waits for a digest in flight, but neither the
// code awaiting it nor the code awaiting a file read that completed before it runs:
// it could call tjs.exit(0).
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'uncaught-error-digest-in-flight.js')
];
const proc = tjs.spawn(args, { stdout: 'pipe', stderr: 'pipe' });
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(status.exit_status, 1, 'exits with an error');
assert.ok(/uncaught-with-digest/.test(stderr), 'dumps the error to stderr');
assert.eq(stdout, '', 'the code awaiting the requests does not run');
