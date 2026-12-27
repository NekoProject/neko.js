// When a worker stops itself (self.close() or an uncaught error), the code awaiting a
// digest that is still in flight does not run any more.
import assert from 'tjs:assert';
import path from 'tjs:path';

for (const mode of [ 'close', 'throw' ]) {
    const args = [
        tjs.exePath,
        'run',
        path.join(import.meta.dirname, 'helpers', 'worker-self-stop-digest-in-flight.js'),
        mode
    ];
    const proc = tjs.spawn(args, { stdout: 'pipe', stderr: 'ignore' });
    const [ status, stdout ] = await Promise.all([ proc.wait(), proc.stdout.text() ]);

    assert.eq(status.exit_status, 0, `${mode}: exits cleanly`);
    assert.eq(stdout, '', `${mode}: the code awaiting the digest does not run`);
}
