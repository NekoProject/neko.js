// `neko compile app.js` next to an app/ directory says what is in the way.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-compile-directory-XXXXXX'));
const taken = navigator.userAgentData.platform === 'Windows' ? 'app.exe' : 'app';

try {
    await neko.makeDir(path.join(dir, taken));
    await neko.writeFile(path.join(dir, 'app.js'), 'console.log(42)');

    const { status, stderr } = await runProgram([ neko.exePath, 'compile', 'app.js' ], { cwd: dir });

    assert.eq(status.exit_status, 1, 'the command fails');
    assert.ok(stderr.includes(`'${taken}' is a directory`), stderr);
} finally {
    await neko.remove(dir, { recursive: true });
}
