import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// The 'load' event fires once the program has run, top-level await included.
const { status, stdout, stderr } = await runProgram([
    neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'load-event.js')
]);

assert.eq(stderr, '');
assert.eq(stdout, 'done\nload');
assert.eq(status.exit_status, 0);
