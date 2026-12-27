// An unhandled rejection in a poll callback stops the program before the next poll
// callback runs, even if both sockets are ready in the same loop iteration.
import assert from 'tjs:assert';
import path from 'tjs:path';

// tjs:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    const args = [
        tjs.exePath,
        'run',
        path.join(import.meta.dirname, 'helpers', 'posix-socket-poll-rejects.js')
    ];
    const proc = tjs.spawn(args, { stdout: 'ignore', stderr: 'pipe' });
    const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

    assert.eq(status.exit_status, 1, 'exits with an error');
    assert.eq(status.term_signal, null, 'is not killed by a signal');
    assert.ok(/poll-callback-rejects/.test(stderr), 'dumps the error to stderr');
}
