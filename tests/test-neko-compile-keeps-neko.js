// The executable that `neko compile` copies the runtime from is not a place to write to.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-compile-neko-XXXXXX'));
const exe = path.join(dir, path.basename(neko.exePath));

try {
    await neko.copyFile(neko.exePath, exe);
    await neko.writeFile(path.join(dir, 'main.js'), 'console.log(42)');

    const { status, stderr } = await runProgram([ exe, 'compile', 'main.js', exe ], { cwd: dir });

    assert.eq(status.exit_status, 1, 'the command fails');
    assert.ok(stderr.includes('would be overwritten'), stderr);

    const { stdout } = await runProgram([ exe, 'eval', 'console.log("still neko")' ], { cwd: dir });

    assert.eq(stdout, 'still neko');
} finally {
    await neko.remove(dir, { recursive: true });
}
