import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// `neko test` exits with 1 however many tests fail. As an exit code, 256 failures would be a success.
const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-runner-test-XXXXXX'));

async function exitCode() {
    const { status } = await runProgram([ neko.exePath, 'test', tmpDir ]);

    return status.exit_status;
}

try {
    await neko.writeFile(path.join(tmpDir, 'test-ok.js'), '');
    assert.eq(await exitCode(), 0, 'all tests pass');

    await neko.writeFile(path.join(tmpDir, 'test-fail-1.js'), 'neko.exit(3);\n');
    await neko.writeFile(path.join(tmpDir, 'test-fail-2.js'), 'throw new Error();\n');
    assert.eq(await exitCode(), 1, 'two tests fail');
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
