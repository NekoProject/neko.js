// The scopes of an import map are absolute, and apply to a program that was
// given with a relative path too.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-run-scope-XXXXXX'));

try {
    await neko.makeDir(path.join(dir, 'app'));
    await neko.writeFile(path.join(dir, 'map.json'), JSON.stringify({ scopes: { './app/': { pkg: './pkg.js' } } }));
    await neko.writeFile(path.join(dir, 'pkg.js'), 'console.log(\'mapped\');');
    await neko.writeFile(path.join(dir, 'app', 'main.js'), 'import \'pkg\';');

    const { stdout, stderr } = await runProgram(
        [ neko.exePath, 'run', '--import-map', 'map.json', 'app/main.js' ], { cwd: dir });

    assert.eq(stdout, 'mapped', stderr);
} finally {
    await neko.remove(dir, { recursive: true });
}
