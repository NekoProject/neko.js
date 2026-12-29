// A program that is started through a symbolic link finds what is next to the real file.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withTree } from './helpers/symlink-tree.js';

await withTree({
    'app/dep.js': 'import * as tool from "./tool.js"; export const isSame = me => tool.me === me;',
    'app/tool.js': `import { isSame } from './dep.js';
        export const me = {};
        console.log(import.meta.main, import.meta.basename, isSame(me));`,
    'bin/tool.js': { link: 'app/tool.js' },
    'bin/again.js': { link: 'bin/tool.js' },
    'link': { link: 'app' },
}, async dir => {
    for (const program of [ 'bin/tool.js', 'bin/again.js', 'link/tool.js', path.join(dir, 'bin', 'tool.js') ]) {
        const { stdout, stderr } = await runProgram([ neko.exePath, 'run', program ], { cwd: dir });

        // Printed once: dep.js imports the program that runs, not a second copy.
        assert.eq(stdout, 'true tool.js true', `${program}: ${stderr}`);
    }
});
