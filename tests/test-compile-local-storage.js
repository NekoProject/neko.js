import assert from 'neko:assert';
import path from 'neko:path';

import { compileHelper, runProgram } from './helpers/run-program.js';


// Nothing creates the home directory of a compiled program up front, so
// localStorage has to.
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-compile-storage-XXXXXX'));

try {
    const exePath = await compileHelper('local-storage-counter', tmpDir);
    const env = { NEKO_HOME: path.join(tmpDir, 'missing', 'home') };

    for (const expected of [ '1', '2' ]) {
        const { status, stdout, stderr } = await runProgram(exePath, { env });

        assert.eq(status.exit_status, 0, `the program runs: ${stderr}`);
        assert.eq(stdout, expected, 'the value persists between runs');
    }
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
