// A preload that reads the program as text has not run it.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    'main.js': 'console.log(\'main\');',
    'preload.js': 'import text from \'./main.js\' with { type: \'text\' }; console.log(text);',
}, async dir => {
    const { status, stdout, stderr } = await runProgram([
        neko.exePath, '--preload', 'preload.js', 'run', 'main.js'
    ], { cwd: dir });

    assert.eq(stdout, 'console.log(\'main\');\nmain', stderr);
    assert.eq(status.exit_status, 0, stderr);
});
