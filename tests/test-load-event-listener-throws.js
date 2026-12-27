import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const { status, stdout, stderr } = await runProgram([
    neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'load-event-listener-throws.js')
]);

assert.eq(stdout, 'load');
assert.ok(stderr.startsWith('Error: from the listener\n'), stderr);
assert.eq(status.exit_status, 1);
