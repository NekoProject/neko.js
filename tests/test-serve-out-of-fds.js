// A process that is out of file descriptors can't listen. The server used to start all the same, on port 0.
import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

if (navigator.userAgentData.platform !== 'Windows') {
    const { status, stdout, stderr } = await runProgram([
        'sh', '-c', 'ulimit -n 64 && exec "$0" "$@"', neko.exePath, 'run',
        path.join(import.meta.dirname, 'helpers', 'serve-out-of-fds.js'),
    ]);

    assert.eq(status.exit_status, 0, stderr);
    assert.eq(stdout, 'EMFILE');
}
