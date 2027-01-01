// A module that has waited for a dependency with top-level await can be imported again, with import()
// and by other modules.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withFiles } from './helpers/with-files.js';

await withFiles({
    'dep.js': 'await new Promise(resolve => setTimeout(resolve, 10));',
    'waits.js': 'import \'./dep.js\'; console.log(\'waits\');',
    'first.js': 'import \'./waits.js\'; console.log(\'first\');',
    'later.js': 'import \'./waits.js\'; console.log(\'later\');',
    'dynamic.js': 'await import(\'./first.js\'); await import(\'./waits.js\'); console.log(\'end\');',
    'static.js': 'await import(\'./first.js\'); await import(\'./later.js\'); console.log(\'end\');',
    'a.js': 'import \'./b.js\'; import \'./dep.js\'; console.log(\'a\');',
    'b.js': 'import \'./a.js\'; console.log(\'b\');',
    'imports-a.js': 'import \'./a.js\';',
    'cycle.js': 'await import(\'./imports-a.js\'); await import(\'./b.js\'); console.log(\'end\');',
}, async dir => {
    for (const [ program, expected ] of [
        [ 'dynamic.js', 'waits\nfirst\nend' ],
        [ 'static.js', 'waits\nfirst\nlater\nend' ],
        [ 'cycle.js', 'b\na\nend' ],
    ]) {
        const { status, stdout, stderr } = await runProgram([ neko.exePath, 'run', program ], { cwd: dir });

        assert.eq(stdout, expected, `${program}: ${stderr}`);
        assert.eq(status.exit_status, 0, stderr);
    }
});
