import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

const { status, stdout, stderr } = await runProgram([
    neko.exePath, 'eval', 'console.log("entered"); await new Promise(() => {}); console.log("not reached")'
]);

assert.eq(stdout, 'entered');
assert.eq(stderr.trim(), 'Warning: Detected unsettled top-level await in <evalScript>');
assert.eq(status.exit_status, 13);

// The value of the expression is not awaited.
const value = await runProgram([ neko.exePath, 'eval', 'new Promise(() => {})' ]);

assert.eq(value.stderr, '');
assert.eq(value.status.exit_status, 0);
