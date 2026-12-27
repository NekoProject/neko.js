import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// A 'beforeunload' listener can still settle it.
const { status, stdout, stderr } = await runProgram([
    neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'unsettled-await-beforeunload.js')
]);

assert.eq(stderr, '');
assert.eq(stdout, 'done');
assert.eq(status.exit_status, 0);
