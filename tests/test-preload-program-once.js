// A program that a preload has loaded doesn't run again. As in Node.js, import.meta.main is false in it.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    'main.js': 'console.log(\'main\', import.meta.main);',
    'importer.js': 'import \'./main.js\'; console.log(\'importer\');',
    'other.js': 'console.log(\'other\', import.meta.main);',
}, async dir => {
    for (const [ preload, expected ] of [
        [ 'main.js', 'main false' ],
        [ 'importer.js', 'main false\nimporter' ],
        [ 'other.js', 'other false\nmain true' ],
    ]) {
        const { status, stdout, stderr } = await runProgram([
            neko.exePath, '--preload', preload, 'run', 'main.js'
        ], { cwd: dir });

        assert.eq(stdout, expected, `${preload}: ${stderr}`);
        assert.eq(status.exit_status, 0, stderr);
    }
});
