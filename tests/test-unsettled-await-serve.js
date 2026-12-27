import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const file = path.join(import.meta.dirname, 'helpers', 'unsettled-await-serve.js');
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'serve', '--port', '0', file ]);

assert.eq(stdout, '', 'the server did not start');
assert.eq(stderr.trim(), `Warning: Detected unsettled top-level await in ${file}`);
assert.eq(status.exit_status, 13);
