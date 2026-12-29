// Files that compiled code imports can import it again when the name it was compiled with goes
// through a symbolic link.

import assert from 'neko:assert';

import { withTree } from './helpers/symlink-tree.js';

const { compile, evalBytecode } = neko.engine;
const encoder = new TextEncoder();

await withTree({
    'app/dep.js': 'import * as main from "./main.js"; export const getMain = () => main;',
    'app/main.js': 'globalThis.fromFile = true;',
    'app/plugin.js': 'export { name } from "./virtual.js";',
    'link': { link: 'app' },
}, async dir => {
    const code = `import { getMain } from './dep.js';
        globalThis.main = getMain();
        export const name = 'compiled';`;

    await evalBytecode(compile(encoder.encode(code), `${dir}/link/main.js`));
    assert.eq(globalThis.main.name, 'compiled', 'dep.js imports the code that imported it');
    assert.eq(globalThis.fromFile, undefined, 'main.js was not loaded from the file');

    compile(encoder.encode('export const name = "virtual";'), `${dir}/link/virtual.js`);
    assert.eq((await import(`${dir}/link/plugin.js`)).name, 'virtual', 'a file imports code that has no file');
});
