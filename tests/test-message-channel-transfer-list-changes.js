import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// The native code must check the lists it gets, since a program can change how they are read or made.

const { status, stdout, stderr } = await runProgram([
    neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'transfer-list-changes.js')
]);

assert.eq(status.term_signal, null, stderr);
assert.eq(status.exit_status, 0, stderr);
assert.eq(stdout, 'done');
