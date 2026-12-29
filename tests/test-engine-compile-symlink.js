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
    'app/broken.js': 'const name: string = "typescript";',
    'app/user.js': 'export { name } from "./broken.js";',
    'link': { link: 'app' },
    'other': { link: 'app' },
}, async dir => {
    const code = `import { getMain } from './dep.js';
        globalThis.main = getMain();
        export const name = 'compiled';`;

    await evalBytecode(compile(encoder.encode(code), `${dir}/link/main.js`));
    assert.eq(globalThis.main.name, 'compiled', 'dep.js imports the code that imported it');
    assert.eq(globalThis.fromFile, undefined, 'main.js was not loaded from the file');

    compile(encoder.encode('export const name = "virtual";'), `${dir}/link/virtual.js`);
    assert.eq((await import(`${dir}/link/plugin.js`)).name, 'virtual', 'a file imports code that has no file');

    assert.eq((await import(`${dir}/other/virtual.js`)).name, 'virtual', 'also through another link');

    const broken = `${dir}/link/broken.js`;

    assert.eq(await import(broken).catch(e => e.name), 'SyntaxError', 'the file is not JavaScript');
    compile(encoder.encode('export const name = "transpiled";'), broken);
    assert.eq((await import(broken)).name, 'transpiled', 'the name stands for the compiled code now');
    assert.eq((await import(`${dir}/link/user.js`)).name, 'transpiled', 'also for a file that imports it');
});
