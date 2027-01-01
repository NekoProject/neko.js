// import.meta.main is true in a program that a preload has only read as text.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    'main.js': 'console.log(import.meta.main);',
    'preload.js': 'import \'./main.js\' with { type: \'text\' };',
}, async dir => {
    const { status, stdout, stderr } = await runProgram([
        neko.exePath, '--preload', 'preload.js', 'run', 'main.js'
    ], { cwd: dir });

    assert.eq(stdout, 'true', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
