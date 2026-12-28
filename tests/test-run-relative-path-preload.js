// A program that was given with a relative path shares its modules with the
// preloads, and finds its dynamic imports after it has changed the directory.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-run-preload-XXXXXX'));
const files = {
    'app/setup.js': 'globalThis.count = (globalThis.count ?? 0) + 1;',
    'app/dep.js': 'export default \'home\';',
    'app/main.js': `
        import './setup.js';

        neko.chdir('other');
        console.log(count, (await import('./dep.js')).default);
    `,
    'other/app/dep.js': 'export default \'wrong\';',
};

try {
    for (const [ name, code ] of Object.entries(files)) {
        await neko.makeDir(path.join(dir, path.dirname(name)), { recursive: true });
        await neko.writeFile(path.join(dir, name), code);
    }

    const { stdout, stderr } = await runProgram(
        [ neko.exePath, '--preload', 'app/setup.js', 'run', 'app/main.js' ], { cwd: dir });

    assert.eq(stdout, '1 home', stderr);
} finally {
    await neko.remove(dir, { recursive: true });
}
