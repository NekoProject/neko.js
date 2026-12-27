// A relative path given to `neko run` can have forward slashes on every
// platform. What the program imports resolves against its directory, and the
// program is one module, however it is imported again.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-run-relative-XXXXXX'));
const files = {
    'app/main.js': `
        import path from 'neko:path';
        import { name } from '../lib/name.js';

        console.log(name, import.meta.main);

        if (import.meta.main) {
            await import(path.resolve('app/main.js'));
        }
    `,
    'lib/name.js': 'import \'../app/main.js\'; export { name } from \'./deep/name.js\';',
    'lib/deep/name.js': 'export const name = \'found\';',
};

try {
    for (const [ name, code ] of Object.entries(files)) {
        await neko.makeDir(path.join(dir, path.dirname(name)), { recursive: true });
        await neko.writeFile(path.join(dir, name), code);
    }

    const { stdout, stderr } = await runProgram([ neko.exePath, 'run', 'app/main.js' ], { cwd: dir });

    assert.eq(stdout, 'found true', stderr);
} finally {
    await neko.remove(dir, { recursive: true });
}
