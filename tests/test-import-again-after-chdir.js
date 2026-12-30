// An import() gives the same module again after the current directory has changed, also when other
// code has imported another file by the same relative path since.

import assert from 'neko:assert';

import { evalCode } from './helpers/eval-code.js';
import { withTree } from './helpers/symlink-tree.js';

const code = `(async () => {
    const compiled = 'globalThis.load = () => import("./x.js");';

    await neko.engine.evalBytecode(neko.engine.compile(new TextEncoder().encode(compiled), 'main.js'));

    // Without './', a path starts from the current directory in a file too.
    for (const load of [ (await import('./bare.js')).load, globalThis.load ]) {
        neko.chdir('lib');

        const first = await load();

        console.log(first.who, (await import('./x.js')).who);
        neko.chdir('..');
        console.log(await load() === first);
    }
})()`;

await withTree({
    'bare.js': 'export const load = () => import("x.js");',
    'x.js': 'export const who = "top";',
    'lib/x.js': 'export const who = "lib";',
}, async dir => {
    for (const [ name, stdout, stderr ] of await evalCode(code, { cwd: dir })) {
        assert.eq(stdout, 'lib top\ntrue\nlib top\ntrue', `${name}: ${stderr}`);
    }
});
