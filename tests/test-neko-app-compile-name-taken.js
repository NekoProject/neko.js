// An executable can't replace a directory, such as the app/ it is made from.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-app-taken-XXXXXX'));
const taken = navigator.userAgentData.platform === 'Windows' ? 'taken.exe' : 'taken';

try {
    await neko.makeDir(path.join(dir, taken));
    await runProgram([ neko.exePath, 'app', 'init' ], { cwd: dir });

    const { status, stderr } = await runProgram([ neko.exePath, 'app', 'compile', 'taken' ], { cwd: dir });

    assert.eq(status.exit_status, 1, 'the command fails');
    assert.ok(stderr.includes(`'${taken}' is a directory`), stderr);
} finally {
    await neko.remove(dir, { recursive: true });
}
