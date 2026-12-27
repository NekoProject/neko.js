// A 'beforeunload' listener that doesn't call preventDefault() doesn't delay the exit:
// the code awaiting what it started does not run, so it can't change the exit code.
import assert from 'tjs:assert';
import path from 'tjs:path';


const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'beforeunload-digest.js')
];
const proc = tjs.spawn(args, { stdout: 'pipe', stderr: 'pipe' });
const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

assert.eq(status.exit_status, 0, `exits cleanly:\n${stderr}`);
assert.eq(stdout, '', 'the code awaiting the digest does not run');
