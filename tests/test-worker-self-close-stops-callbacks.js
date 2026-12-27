// self.close() lets the callback that calls it finish, with its microtasks. No other
// callback runs after it, not even one that is already due.
import assert from 'tjs:assert';
import path from 'tjs:path';

const args = [
    tjs.exePath,
    'run',
    path.join(import.meta.dirname, 'helpers', 'worker-self-close-stops-callbacks.js')
];
const proc = tjs.spawn(args, { stdout: 'pipe', stderr: 'ignore' });
const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

assert.eq(status.exit_status, 0, 'exits cleanly');
assert.equal(stdout.trim().split('\n'), [ 'callback', 'microtask' ], 'the next timer does not run');
