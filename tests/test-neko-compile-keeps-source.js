// `neko compile` never writes the executable over the file it is made from. Without an
// output name that would happen to a source file without an extension.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-compile-source-XXXXXX'));
const isWindows = navigator.userAgentData.platform === 'Windows';
const name = isWindows ? 'start.exe' : 'start';
const source = 'console.log(42)\n';

try {
    await neko.writeFile(path.join(dir, name), source);

    const commands = [ [ name ], [ name, name ], [ name, path.join(dir, name) ] ];

    if (isWindows) {
        commands.push([ 'START.EXE' ]);
    } else {
        await neko.symlink(name, path.join(dir, 'link'));
        commands.push([ name, 'link' ]);
    }

    for (const args of commands) {
        const { status, stderr } = await runProgram([ neko.exePath, 'compile', ...args ], { cwd: dir });

        assert.eq(status.exit_status, 1, `compile ${args} fails`);
        assert.ok(stderr.includes('would be overwritten'), stderr);
        assert.eq(new TextDecoder().decode(await neko.readFile(path.join(dir, name))), source, 'the source is intact');
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
