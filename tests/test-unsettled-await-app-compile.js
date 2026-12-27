import assert from 'neko:assert';
import path from 'neko:path';

import { compileAppHelper, runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-unsettled-await-XXXXXX'));

try {
    const exe = await compileAppHelper('unsettled-await', dir);
    const { status, stdout, stderr } = await runProgram([ exe ], { env: { NEKO_HOME: path.join(dir, 'home') } });

    assert.eq(stdout, 'entered');
    assert.ok(stderr.startsWith('Warning: Detected unsettled top-level await in '), stderr);
    assert.eq(status.exit_status, 13);
} finally {
    await neko.remove(dir, { recursive: true });
}
