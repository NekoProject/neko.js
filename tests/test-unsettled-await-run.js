import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// As in Node.js, a program that ends while its top-level await is still waiting did
// not succeed: there is a warning and the exit code is 13.
const file = path.join(import.meta.dirname, 'helpers', 'unsettled-await.js');
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'run', file ]);

assert.eq(stdout, 'entered');
assert.eq(stderr.trim(), `Warning: Detected unsettled top-level await in ${file}`);
assert.eq(status.exit_status, 13);
