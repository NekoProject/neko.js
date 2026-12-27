import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// The event does not depend on globals that the program may have replaced.
const { status, stdout, stderr } = await runProgram([
    neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'load-event-globals-replaced.js')
]);

assert.eq(stderr, '');
assert.eq(stdout, 'load');
assert.eq(status.exit_status, 0);
