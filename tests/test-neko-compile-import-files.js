// The files that a compiled program imports are named by their real path, although the name of the
// program itself is relative.

import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';
import { withTree } from './helpers/symlink-tree.js';

// Without a top-level await, which back.js would wait for when it imports the program.
const main = `
export const who = 'program';

(async () => {
    const absolute = file => neko.cwd + '/' + file;
    const once = await import('./once.js');

    console.log('once:', once === await import(absolute('once.js')));
    console.log('back:', (await import('./back.js')).who);
    console.log('user:', (await import(absolute('main.js'))).who);
    console.log('chdir:', (await (await import('./chdir.js')).load()).who);
})();
`;

await withTree({
    'src/main.js': main,
    'dir/main.js': 'export const who = "file of the user";',
    'dir/once.js': '',
    'dir/back.js': 'export { who } from "./main.js";',
    'dir/chdir.js': 'export const load = () => { neko.chdir(".."); return import("./late.js"); };',
    'dir/late.js': 'export const who = "late";',
}, async dir => {
    const exe = path.join(dir, 'program.exe');
    const compiled = await runProgram([ neko.exePath, 'compile', path.join(dir, 'src', 'main.js'), exe ]);

    assert.eq(compiled.status.exit_status, 0, compiled.stderr);

    const { stdout, stderr } = await runProgram([ exe ], { cwd: path.join(dir, 'dir') });

    assert.eq(stdout, 'once: true\nback: program\nuser: file of the user\nchdir: late', stderr);
});
