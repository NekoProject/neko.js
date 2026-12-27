import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// A program that failed was not loaded.
for (const name of [ 'load-event-entry-fails', 'load-event-entry-fails-after-await' ]) {
    const { status, stdout, stderr } = await runProgram([
        neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', `${name}.js`)
    ]);

    assert.eq(stdout, '', `${name}: no 'load' event`);
    assert.ok(stderr.includes('the entry failed'), stderr);
    assert.eq(status.exit_status, 1);
}
