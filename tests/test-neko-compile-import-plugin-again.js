// The imports of a file that a compiled program has loaded by its absolute path keep their
// meaning when the program also imports that file by a relative path.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withTree } from './helpers/symlink-tree.js';

const main = `
export const who = 'program';

(async () => {
    const { load } = await import(neko.cwd + '/plugin.js');
    const first = await load();

    await import('./plugin.js');
    console.log(first.who, (await load()).who);
})();
`;

await withTree({
    'src/main.js': main,
    'dir/main.js': 'export const who = "user";',
    'dir/plugin.js': 'export const load = () => import("./main.js");',
}, async dir => {
    const exe = path.join(dir, 'program.exe');
    const compiled = await runProgram([ neko.exePath, 'compile', path.join(dir, 'src', 'main.js'), exe ]);

    assert.eq(compiled.status.exit_status, 0, compiled.stderr);

    const { stdout, stderr } = await runProgram([ exe ], { cwd: path.join(dir, 'dir') });

    assert.eq(stdout, 'user user', stderr);
});
