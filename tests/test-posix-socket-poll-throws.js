// An error thrown by a poll callback is uncaught: it stops the program.
import assert from 'tjs:assert';
import path from 'tjs:path';

// tjs:posix-socket is not available on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    const args = [
        tjs.exePath,
        'run',
        path.join(import.meta.dirname, 'helpers', 'posix-socket-poll-throws.js')
    ];
    const proc = tjs.spawn(args, { stdout: 'ignore', stderr: 'pipe' });
    const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text() ]);

    assert.eq(status.exit_status, 1, 'exits with an error');
    assert.eq(status.term_signal, null, 'is not killed by a signal');
    assert.ok(/poll-callback-throws/.test(stderr), 'dumps the error to stderr');
}
