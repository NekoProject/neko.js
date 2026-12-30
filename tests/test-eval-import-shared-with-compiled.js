// A file is one module for `neko eval` and for code that compile() got a relative name for,
// whichever of them imports it first.

import assert from 'neko:assert';

import { evalCode } from './helpers/eval-code.js';
import { withTree } from './helpers/symlink-tree.js';

const code = `(async () => {
    const run = async (source, name) => {
        await neko.engine.evalBytecode(neko.engine.compile(new TextEncoder().encode(source), name));

        return globalThis.imported;
    };

    const first = await import('./first.js');

    console.log(await run('import * as m from "./dep.js"; globalThis.imported = m;', 'a.js') === first.dep);

    const second = await run('import * as m from "./second.js"; globalThis.imported = m;', 'b.js');

    console.log(second === await import('./link.js'), second === await import(neko.cwd + '/second.js'));
})()`;

await withTree({
    'first.js': 'import * as dep from "./dep.js"; export { dep };',
    'dep.js': '',
    'second.js': '',
    'link.js': { link: 'second.js' },
}, async dir => {
    for (const [ name, stdout, stderr ] of await evalCode(code, { cwd: dir })) {
        assert.eq(stdout, 'true\ntrue true', `${name}: ${stderr}`);
    }
});
