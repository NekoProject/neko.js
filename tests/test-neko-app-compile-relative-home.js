// The files of an app are found by their absolute path. With a relative
// NEKO_HOME they would be lost when the app changes the current directory, and
// one that starts with 'tjs:' would give them the internal modules.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const windows = navigator.userAgentData.platform === 'Windows';
const home = windows ? 'home' : 'tjs:home';
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-app-relative-home-XXXXXX'));

try {
    await runProgram([ neko.exePath, 'app', 'init' ], { cwd: dir });
    await neko.writeFile(path.join(dir, 'app', 'src', 'late.js'), 'console.log(\'found\');');
    await neko.writeFile(path.join(dir, 'app', 'src', 'main.js'), `
        neko.chdir('app');
        await import('./late.js');
        console.log(await import('tjs:internal/core').then(() => 'loaded', e => e.message));
    `);

    const exe = path.join(dir, windows ? 'test.exe' : 'test');
    const compiled = await runProgram([ neko.exePath, 'app', 'compile', exe ], { cwd: dir });

    assert.eq(compiled.status.exit_status, 0, compiled.stderr);

    const { stdout, stderr } = await runProgram([ exe ], { cwd: dir, env: { NEKO_HOME: home } });

    assert.eq(stdout.replaceAll('\r', ''), 'found\nmodule \'tjs:internal/core\' is not exposed to user code', stderr);
} finally {
    await neko.remove(dir, { recursive: true });
}
