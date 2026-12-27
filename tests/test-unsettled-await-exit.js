import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// neko.exit() ends the program on purpose, with the exit code it is given.
for (const code of [ 0, 7 ]) {
    const { status, stderr } = await runProgram([
        neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'unsettled-await-exit.js'), String(code)
    ]);

    assert.eq(stderr, '');
    assert.eq(status.exit_status, code);
}
