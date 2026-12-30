// Code without a file of its own imports from the directory it was started in, as in Node.js,
// also after the current directory has changed.

import assert from 'neko:assert';
import path from 'neko:path';

import { evalCode } from './helpers/eval-code.js';
import { withTree } from './helpers/symlink-tree.js';

await withTree({
    'who.js': 'export const who = "top";',
    'lib/who.js': 'export const who = "lib";',
    'chdir.js': 'neko.chdir("lib"); console.log((await import("./who.js")).who);',
    'preload.js': 'neko.chdir("lib");',
    'link.js': { link: 'lib/who.js' },
    'lib/link.js': { link: 'who.js' },
}, async dir => {
    const show = file => `import('${file}').then(({ who }) => console.log(who))`;

    for (const [ code, expected, args ] of [
        [ `neko.chdir('lib'); ${show('./who.js')}`, 'top' ],
        [ `${show('./who.js')}; neko.chdir('lib')`, 'top' ],
        [ show('./who.js'), 'top', [ '--preload', path.join(dir, 'preload.js') ] ],
        [ 'import("./chdir.js")', 'top' ],
        // Relative to lib/, the file that link.js stands for has the name of the one that is loaded.
        [ `import('./who.js').then(() => { neko.chdir('lib'); return ${show('./link.js')}; })`, 'lib' ],
    ]) {
        for (const [ name, stdout, stderr ] of await evalCode(code, { cwd: dir, args })) {
            assert.eq(stdout, expected, `${name}: ${code} ${stderr}`);
        }
    }
});
