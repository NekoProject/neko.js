// As in Node.js, a line of the REPL imports from the directory that is current when it is entered.

import assert from 'neko:assert';

import { withTree } from './helpers/symlink-tree.js';
import { withRepl } from './helpers/terminal.js';

await withTree({
    'who.js': 'export const who = "top";',
    'lib/who.js': 'export const who = "lib";',
}, dir => {
    // A line with the path itself would not fit on the terminal.
    neko.env.TEST_DIR = dir;

    return withRepl(enterLines);
});

async function enterLines(repl) {
    for (const [ line, output ] of [
        [ 'neko.chdir(neko.env.TEST_DIR)', 'undefined' ],
        [ 'top = await import("./who.js"); top === await import(neko.cwd + "/who.js")', 'true' ],
        [ 'neko.chdir("lib"); (await import("./who.js")).who', '\'top\'' ],
        [ '(await import("./who.js")).who', '\'lib\'' ],
        [ 'neko.chdir("..")', 'undefined' ],
        [ 'top === await import("./who.js")', 'true' ],
    ]) {
        await repl.type(`${line}\r`);
        await repl.waitFor(`${line}\n${output}`);
        await repl.waitFor('\n> ');
    }

    await repl.type('\x04');
    assert.eq(await repl.wait(), 0);
}
