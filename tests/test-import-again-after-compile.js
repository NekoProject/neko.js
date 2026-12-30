// An import() that gave a file gives it again after compile() was given its relative name. Each
// file has only one importer, because another one could already settle what the name means.

import assert from 'neko:assert';

import { evalCode } from './helpers/eval-code.js';
import { withTree } from './helpers/symlink-tree.js';

const code = `(async () => {
    const { load } = await import('./user.js');

    neko.setImportMap({ imports: { mapped: './c.js' } }, '.');

    const show = async () => console.log((await load()).who, (await import('./b.js')).who, (await import('mapped')).who);

    await show();

    for (const name of [ 'a.js', 'b.js', 'c.js' ]) {
        neko.engine.compile(new TextEncoder().encode('export const who = "compiled";'), name);
    }

    await show();
})()`;

await withTree({
    'user.js': 'export const load = () => import("./a.js");',
    'a.js': 'export const who = "a";',
    'b.js': 'export const who = "b";',
    'c.js': 'export const who = "c";',
}, async dir => {
    for (const [ name, stdout, stderr ] of await evalCode(code, { cwd: dir })) {
        assert.eq(stdout, 'a b c\na b c', `${name}: ${stderr}`);
    }
});
