import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// The next process has the localStorage items that were assigned as properties,
// without the ones that were deleted.
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-storage-persist-XXXXXX'));

try {
    const env = { NEKO_HOME: tmpDir };
    const write = 'localStorage.kept = 1; localStorage.deleted = 1; delete localStorage.deleted;';
    const first = await runProgram([ neko.exePath, 'eval', write ], { env });

    assert.eq(first.status.exit_status, 0, `the items are stored: ${first.stderr}`);

    const read = 'console.log(JSON.stringify(Object.entries(localStorage)))';
    const second = await runProgram([ neko.exePath, 'eval', read ], { env });

    assert.eq(second.stdout, '[["kept","1"]]', `the next process: ${second.stderr}`);
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
