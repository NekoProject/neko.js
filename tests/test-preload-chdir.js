// A preload can change the current directory. The program is still the file
// that its path named when neko was started.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-preload-chdir-XXXXXX'));
const program = name => `
    console.log('${name}', neko.args.at(-1), import.meta.main);
    export default { fetch() {} };
    // Ends neko serve, too.
    setTimeout(() => neko.exit(0));
`;

try {
    await neko.makeDir(path.join(dir, 'other'));
    await neko.writeFile(path.join(dir, 'preload.js'), 'neko.chdir(\'other\');');
    await neko.writeFile(path.join(dir, 'main.js'), program('outer'));
    await neko.writeFile(path.join(dir, 'other', 'main.js'), program('inner'));

    const preload = [ neko.exePath, '--preload', 'preload.js' ];
    const [ run, serve ] = await Promise.all([
        runProgram([ ...preload, 'run', 'main.js' ], { cwd: dir }),
        runProgram([ ...preload, 'serve', '--port', '0', 'main.js' ], { cwd: dir }),
    ]);

    assert.eq(run.stdout, 'outer main.js true', run.stderr);
    assert.eq(serve.stdout.split(/\r?\n/)[0], 'outer main.js false', serve.stderr);
} finally {
    await neko.remove(dir, { recursive: true });
}
