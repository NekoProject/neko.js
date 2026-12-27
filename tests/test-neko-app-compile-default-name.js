// Without a name, the executable is called like the current directory.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-app-name-XXXXXX'));
const dir = path.join(tmpDir, 'hello');
const options = { cwd: dir, env: { NEKO_HOME: path.join(tmpDir, 'home') } };

try {
    await neko.makeDir(dir);

    for (const command of [ 'init', 'compile' ]) {
        const { status, stderr } = await runProgram([ neko.exePath, 'app', command ], options);

        assert.eq(status.exit_status, 0, `app ${command}: ${stderr}`);
    }

    const exe = path.join(dir, navigator.userAgentData.platform === 'Windows' ? 'hello.exe' : 'hello');
    const { stdout, stderr } = await runProgram([ exe ], options);

    assert.eq(stdout, 'Hello from tpk!', stderr);
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
