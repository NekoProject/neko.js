import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// localStorage keeps its values in memory when the data directory can't be
// created. A file in the place of its parent does that even when running as root.
const { status, stdout, stderr } = await runProgram(
    [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'local-storage-write.js') ],
    { env: { NEKO_HOME: path.join(import.meta.path, 'home') } }
);

assert.eq(status.exit_status, 0, `localStorage works: ${stderr}`);
assert.eq(stdout, '1 null 0', 'the values are kept in memory');
