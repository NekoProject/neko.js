// A program that a preload has run ends normally, also if only a dependency of it has a top-level await.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    'dep.js': 'await new Promise(resolve => setTimeout(resolve, 10));',
    'main.js': 'import \'./dep.js\'; console.log(\'main\');',
    'preload.js': 'import \'./main.js\'; addEventListener(\'load\', () => console.log(\'load\'));',
    // From 'load', so that the order of the output is always the same.
    'start-worker.js': 'addEventListener(\'load\', () => new Worker(\'main.js\'));',
}, async dir => {
    for (const [ program, expected ] of [
        [ 'main.js', 'main\nload' ],
        // Once on the main thread and once in the Worker, which has no 'load' event.
        [ 'start-worker.js', 'main\nload\nmain' ],
    ]) {
        const { status, stdout, stderr } = await runProgram([
            neko.exePath, '--preload', 'preload.js', 'run', program
        ], { cwd: dir });

        assert.eq(stderr, '', program);
        assert.eq(stdout, expected, program);
        assert.eq(status.exit_status, 0, program);
    }
});
