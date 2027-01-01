// JS and a module can call each other for more than a few levels. The interpreter of the released
// builds took 16.6 KB of the stack for each, so a RangeError came after 40 (NJS-552).

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const helper = path.join(import.meta.dirname, 'helpers', 'wasm-nested-calls.js');

async function levels(...options) {
    const { status, stdout, stderr } = await runProgram([ neko.exePath, ...options, 'run', helper ]);

    assert.eq(status.exit_status, 0, stderr);

    return Number(stdout);
}

const [ byDefault, with1MB ] = await Promise.all([ levels(), levels('--stack-size', '1048576') ]);

assert.ok(with1MB > 0, 'JS and the module called each other');

// Functions that aren't optimized take far more of the stack. Debug builds have 2 MB instead of
// 1 MB for that, and nothing else tells a test that it runs in one.
const isDebug = byDefault > with1MB * 1.5;

if (!isDebug && !neko.env.ASAN_OPTIONS) {
    assert.ok(byDefault >= 64, `only ${byDefault} levels`);
}
