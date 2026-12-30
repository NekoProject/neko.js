// A relative base directory of an import map starts from the directory that is current when the
// map is set, whoever imports and whatever the current directory is then.

import assert from 'neko:assert';
import path from 'neko:path';

import { evalCode } from './helpers/eval-code.js';
import { withTree } from './helpers/symlink-tree.js';

const setMap = 'neko.chdir("lib"); neko.setImportMap({ imports: { dep: "./dep.js" } }, "."); neko.chdir("..");';
const show = `(async () => {
    const dep = await import('dep');

    console.log(dep.who, dep === (await import('./user.js')).dep);
})()`;

await withTree({
    'dep.js': 'export const who = "top";',
    'user.js': 'import * as dep from "dep"; export { dep };',
    'lib/dep.js': 'export const who = "lib";',
    'preload.js': setMap,
}, async dir => {
    for (const [ code, args ] of [
        [ `${setMap} ${show}` ],
        [ show, [ '--preload', path.join(dir, 'preload.js') ] ],
    ]) {
        for (const [ name, stdout, stderr ] of await evalCode(code, { cwd: dir, args })) {
            assert.eq(stdout, 'lib true', `${name} ${args}: ${stderr}`);
        }
    }
});
