// remove() goes back to the threadpool every millisecond, and goes on in any of its threads. When that
// thread had not allocated memory yet, growing a buffer could crash on macOS. With this many threads,
// almost every one is new. Other platforms don't have the bug: Linux gives each thread an empty heap
// from the start, and remove() doesn't use the threadpool like this on Windows.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

if (navigator.userAgentData.platform === 'macOS') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-remove-new-threads-XXXXXX'));

    try {
        const helper = path.join(import.meta.dirname, 'helpers', 'remove-small-directories.js');
        const { status, stderr } = await runProgram([ neko.exePath, 'run', helper, dir ], {
            env: { UV_THREADPOOL_SIZE: '512' }
        });

        assert.eq(status.term_signal, null, `the child was not killed by a signal:\n${stderr}`);
        assert.eq(status.exit_status, 0, `the child removed everything:\n${stderr}`);
    } finally {
        await neko.remove(dir);
    }
}
