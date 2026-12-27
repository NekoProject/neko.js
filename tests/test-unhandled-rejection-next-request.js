// When several requests complete in the same loop iteration, the code awaiting the
// first one runs before the second one is looked at. If that code throws, the
// program stops there, and the others can't call tjs.exit(0).
import assert from 'tjs:assert';
import path from 'tjs:path';


const helper = path.join(import.meta.dirname, 'helpers', 'unhandled-rejection-next-request.js');

for (const request of [ 'stat', 'readFile', 'lookup', 'digest' ]) {
    const proc = tjs.spawn([ tjs.exePath, 'run', helper, request ], { stdout: 'ignore', stderr: 'pipe' });
    const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

    assert.eq(status.exit_status, 1, `${request}: exits with an error`);
    assert.ok(/first-request-throws/.test(stderr), `${request}: dumps the error to stderr`);
}
