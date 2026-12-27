import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// A module that the program imports keeps it from running, too.
const file = path.join(import.meta.dirname, 'helpers', 'unsettled-await-import.js');
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'run', file ]);

assert.eq(stdout, 'entered');
assert.eq(stderr.trim(), `Warning: Detected unsettled top-level await in ${file}`);
assert.eq(status.exit_status, 13);
