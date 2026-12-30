// Code that compile() got a relative name for keeps it in `neko eval`: relative imports find it,
// but the absolute path of a file with the same name is that file.

import assert from 'neko:assert';

import { evalCode } from './helpers/eval-code.js';
import { withTree } from './helpers/symlink-tree.js';

const code = `(async () => {
    const compile = (source, name) => neko.engine.compile(new TextEncoder().encode(source), name);
    const show = async specifier => console.log(await import(specifier).then(m => m.who, e => e.name));

    compile('export const who = "compiled";', 'config.js');
    await show('./config.js');
    await show('config.js');
    await show('./user.js');
    await show(neko.cwd + '/config.js');
    await show('./config.js');

    // What is left of a failed import must not make the path of the file mean the compiled code.
    try {
        compile('import "./broken.js";', 'main.js');
    } catch (e) {
        console.log(e.name);
    }

    compile('export const who = "compiled";', 'broken.js');
    await show('./broken.js');
    await show(neko.cwd + '/broken.js');
})()`;

await withTree({
    'config.js': 'export const who = "file";',
    'user.js': 'import { who as name } from "./config.js"; export const who = `user of ${name}`;',
    'broken.js': 'const who: string = "typescript";',
}, async dir => {
    const expected = [
        'compiled', 'compiled', 'user of compiled', 'file', 'compiled', 'SyntaxError', 'compiled', 'SyntaxError',
    ];

    for (const [ name, stdout, stderr ] of await evalCode(code, { cwd: dir })) {
        assert.eq(stdout, expected.join('\n'), `${name}: ${stderr}`);
    }
});
