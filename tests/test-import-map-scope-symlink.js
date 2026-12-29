// A scope of an import map applies to the files in it when its path, or that of the program,
// goes through a symbolic link.

import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';
import { withTree } from './helpers/symlink-tree.js';

await withTree({
    'app/main.js': 'import "pkg";',
    'global.js': 'console.log("global");',
    'scoped.js': 'console.log("scoped");',
    'link': { link: 'app' },
    'main.js': { link: 'app/main.js' },
}, async dir => {
    for (const scope of [ './app/', './link/', './link/main.js', './main.js' ]) {
        await neko.writeFile(`${dir}/map.json`, JSON.stringify({
            imports: { pkg: './global.js' },
            scopes: { [scope]: { pkg: './scoped.js' }, './missing/': { pkg: './global.js' } },
        }));

        for (const program of [ 'app/main.js', 'link/main.js', 'main.js' ]) {
            const { stdout, stderr } = await runProgram(
                [ neko.exePath, 'run', '--import-map', 'map.json', program ], { cwd: dir });

            assert.eq(stdout, 'scoped', `${program} is in the scope ${scope}: ${stderr}`);
        }
    }
});
