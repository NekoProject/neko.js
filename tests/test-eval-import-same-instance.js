// A file that code without a file of its own imports is one module, however its path is written.

import assert from 'neko:assert';

import { evalCode } from './helpers/eval-code.js';
import { withTree } from './helpers/symlink-tree.js';

const code = `(async () => {
    const url = new URL('file:///');

    url.pathname = neko.cwd.replaceAll('\\\\', '/') + '/once.js';
    neko.setImportMap({ imports: { mapped: './once.js' } }, '.');

    const once = await import('./once.js');

    for (const specifier of [
        './lib/../once.js', 'once.js', neko.cwd + '/once.js', url.href, './link.js', 'mapped',
    ]) {
        console.log(await import(specifier) === once);
    }

    console.log('eval()', await eval("import('./once.js')") === once);
    console.log('dep.js', (await import('./lib/dep.js')).once === once);
})()`;

await withTree({
    'once.js': 'console.log("init");',
    'lib/dep.js': 'import * as once from "../once.js"; export { once };',
    'link.js': { link: 'once.js' },
}, async dir => {
    const expected = [
        'init', ...Array(6).fill('true'), 'eval() true', 'dep.js true',
    ].join('\n');

    for (const [ name, stdout, stderr ] of await evalCode(code, { cwd: dir })) {
        assert.eq(stdout, expected, `${name}: ${stderr}`);
    }
});
