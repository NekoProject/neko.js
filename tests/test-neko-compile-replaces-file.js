// An executable that replaces a file can be run, whatever the permissions of that file
// were, even while the old one is running.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const isWindows = navigator.userAgentData.platform === 'Windows';
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-compile-replaces-XXXXXX'));
const options = { cwd: dir, env: { NEKO_HOME: path.join(dir, 'home') } };
const exe = path.join(dir, isWindows ? 'program.exe' : 'program');
const entry = path.join('app', 'src', 'main.js');

const compile = async (...command) => {
    const { status, stderr } = await runProgram([ neko.exePath, ...command ], options);

    assert.eq(status.exit_status, 0, `${command}: ${stderr}`);
};

try {
    await compile('app', 'init');
    await neko.writeFile(path.join(dir, entry), `
        console.log('started');
        await neko.stdin.getReader().read();
    `);

    for (const command of [ [ 'compile', entry, exe ], [ 'app', 'compile', exe ] ]) {
        await neko.writeFile(exe, 'an old file', { mode: 0o644 });
        await neko.chmod(exe, 0o644);
        await compile(...command);

        if (isWindows) {
            // There, the file of a running program can't be replaced.
            assert.eq((await runProgram([ exe ], { ...options, stdin: 'ignore' })).stdout, 'started');
            continue;
        }

        const running = neko.spawn([ exe ], { ...options, stdin: 'pipe', stdout: 'pipe' });
        const { value } = await running.stdout.getReader().read();

        assert.eq(new TextDecoder().decode(value).trim(), 'started');
        await compile(...command);
        await running.stdin.getWriter().close();
        assert.eq((await running.wait()).exit_status, 0, 'the old program is not disturbed');
    }

    const names = [];

    for await (const { name } of await neko.readDir(dir)) {
        names.push(name);
    }

    assert.eq(names.sort().join(), `app,home,${path.basename(exe)}`, 'no temporary file is left');
} finally {
    await neko.remove(dir, { recursive: true });
}
