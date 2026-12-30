// The base directory of an import map can be relative, although the files in its scopes have
// absolute names.

import assert from 'neko:assert';

import { evalCode } from './helpers/eval-code.js';
import { withTree } from './helpers/symlink-tree.js';

await withTree({
    'lib/user.js': 'export { who } from "dep";',
    'user.js': 'export { who } from "dep";',
    'scoped.js': 'export const who = "scoped";',
    'plain.js': 'export const who = "plain";',
}, async dir => {
    const code = `(async () => {
        neko.setImportMap({ imports: { dep: './plain.js' }, scopes: { './lib/': { dep: './scoped.js' } } }, '.');
        console.log((await import('./lib/user.js')).who, (await import('./user.js')).who);
    })()`;

    for (const [ name, stdout, stderr ] of await evalCode(code, { cwd: dir })) {
        assert.eq(stdout, 'scoped plain', `${name}: ${stderr}`);
    }
});
