import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

// The program never starts, and the warning names the preload.
const preload = path.join(import.meta.dirname, 'helpers', 'unsettled-await.js');
const { status, stdout, stderr } = await runProgram([
    neko.exePath, '--preload', preload, 'run', path.join(import.meta.dirname, 'helpers', 'hello.js')
]);

assert.eq(stdout, 'entered');
assert.eq(stderr.trim(), `Warning: Detected unsettled top-level await in ${preload}`);
assert.eq(status.exit_status, 13);
