// A name that the user did not choose replaces an earlier executable, but no other file.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';

const tmpDir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-compile-taken-XXXXXX'));
const dir = path.join(tmpDir, 'hello');
const name = navigator.userAgentData.platform === 'Windows' ? 'hello.exe' : 'hello';
const file = path.join(dir, name);
const options = { cwd: dir, env: { NEKO_HOME: path.join(tmpDir, 'home') } };
const run = (...args) => runProgram([ neko.exePath, ...args ], options);

try {
    await neko.makeDir(dir);
    await neko.writeFile(path.join(dir, 'hello.js'), 'console.log("Hello from compile!")');
    await run('app', 'init');

    for (const [ command, output ] of [
        [ [ 'compile', 'hello.js' ], 'Hello from compile!' ],
        [ [ 'app', 'compile' ], 'Hello from tpk!' ],
    ]) {
        for (const content of [ '', '#!/bin/sh\necho "a script of the user"\n' ]) {
            await neko.writeFile(file, content);

            const { status, stderr } = await run(...command);

            assert.eq(status.exit_status, 1, `${command} fails`);
            assert.ok(stderr.includes(`'${name}' already exists`), stderr);
            assert.eq(new TextDecoder().decode(await neko.readFile(file)), content, 'the file is intact');
        }

        await neko.remove(file);

        for (const attempt of [ 'first', 'second' ]) {
            const { status, stderr } = await run(...command);

            assert.eq(status.exit_status, 0, `${attempt} ${command}: ${stderr}`);
        }

        assert.eq((await runProgram([ file ], options)).stdout, output);

        // Linux still refuses to write to a program that has exited (ETXTBSY) while another process,
        // such as a monitoring agent, is reading its /proc/<pid>/cmdline or maps.
        await neko.remove(file);
    }
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
