// A preload that handles the error of the program's module doesn't make the program succeed.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    'main.js': 'console.log(\'main\'); throw new Error(\'boom\');',
    'catch.js': 'await import(\'./main.js\').catch(e => console.log(\'caught\', e.message));',
}, async dir => {
    const { status, stdout, stderr } = await runProgram([
        neko.exePath, '--preload', 'catch.js', 'run', 'main.js'
    ], { cwd: dir });

    assert.eq(stdout, 'main\ncaught boom');
    assert.ok(stderr.includes('Error: boom'), stderr);
    assert.eq(status.exit_status, 1);
});
