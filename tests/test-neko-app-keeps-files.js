// `neko app pack` and `neko app compile` never write over a file of the app.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-app-files-XXXXXX'));
// On Windows, app compile adds .exe to any other name.
const name = path.join('app', 'tool.exe');

try {
    await runProgram([ neko.exePath, 'app', 'init' ], { cwd: dir });
    await neko.writeFile(path.join(dir, name), 'part of the app');

    for (const command of [ 'pack', 'compile' ]) {
        const { status, stderr } = await runProgram([ neko.exePath, 'app', command, name ], { cwd: dir });

        assert.eq(status.exit_status, 1, `app ${command} fails`);
        assert.ok(stderr.includes('would be overwritten'), stderr);
        assert.eq(new TextDecoder().decode(await neko.readFile(path.join(dir, name))), 'part of the app');
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
