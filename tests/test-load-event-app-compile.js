import assert from 'neko:assert';
import path from 'neko:path';

import { compileAppHelper, runProgram } from './helpers/run-program.js';

// The same as with `neko run`.
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-load-event-XXXXXX'));

try {
    const exe = await compileAppHelper('load-event', dir);
    const { status, stdout, stderr } = await runProgram([ exe ], { env: { NEKO_HOME: path.join(dir, 'home') } });

    assert.eq(stderr, '');
    assert.eq(stdout, 'done\nload');
    assert.eq(status.exit_status, 0);
} finally {
    await neko.remove(dir, { recursive: true });
}
