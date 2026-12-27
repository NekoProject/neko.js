import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// Only what the program itself awaits counts, as in Node.js.
const { status, stdout, stderr } = await runProgram([
    neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'unsettled-not-awaited.js')
]);

assert.eq(stderr, '');
assert.eq(stdout, 'done\nentered');
assert.eq(status.exit_status, 0);
