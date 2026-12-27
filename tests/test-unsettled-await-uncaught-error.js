import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// An uncaught error is why the program ended, so only that is reported.
const { status, stderr } = await runProgram([
    neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'unsettled-await-uncaught-error.js')
]);

assert.ok(stderr.includes('from the timer'), stderr);
assert.ok(!stderr.includes('Warning:'), stderr);
assert.eq(status.exit_status, 1);
