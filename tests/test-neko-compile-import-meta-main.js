// The entry of a standalone executable is the main module, what it imports is not.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-compile-main-XXXXXX'));
const options = { cwd: dir, env: { NEKO_HOME: path.join(dir, 'home') } };
const run = (...args) => runProgram([ neko.exePath, ...args ], options);
const suffix = navigator.userAgentData.platform === 'Windows' ? '.exe' : '';

try {
    await run('app', 'init');
    await neko.writeFile(path.join(dir, 'app', 'src', 'dep.js'), 'console.log("dep", import.meta.main);');

    const entry = path.join(dir, 'app', 'src', 'main.js');
    const dep = JSON.stringify(path.join(dir, 'app', 'src', 'dep.js'));

    for (const [ specifier, ...command ] of [
        [ dep, 'compile', entry, 'program' ],
        [ '"./dep.js"', 'app', 'compile', 'program' ],
    ]) {
        await neko.writeFile(entry, `await import(${specifier}); console.log("entry", import.meta.main);`);

        const { status, stderr } = await run(...command);

        assert.eq(status.exit_status, 0, stderr);

        const program = await runProgram([ path.join(dir, `program${suffix}`) ], options);

        assert.eq(program.stdout.split(/\r?\n/).join(), 'dep false,entry true', `${command}: ${program.stderr}`);
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
