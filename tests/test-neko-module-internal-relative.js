import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';


// Code run with `neko eval` has no directory, so './tjs:internal/core' resolves
// to the name of the internal module.
const code = 'import("./tjs:internal/core").then(() => console.log("loaded"), e => console.log(`${e.name}: ${e.message}`))';
const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', code ]);

assert.eq(stdout, 'ReferenceError: module \'tjs:internal/core\' is not exposed to user code', stderr);
