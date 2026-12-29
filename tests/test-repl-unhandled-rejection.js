import assert from 'neko:assert';

import { withRepl } from './helpers/terminal.js';

// A rejection that nothing handles is shown like an error of a callback, and the session goes on.
await withRepl(async repl => {
    await repl.type('(async () => { await 1; throw new Error("async " + 1); })(); 40\r');
    await repl.waitFor('\n40\n> ');
    await repl.waitFor('Uncaught Error: async 1');
    await repl.waitFor('\n> ');

    await repl.type('setTimeout(() => Promise.reject(new Error("timer " + 1)), 200); 41\r');
    await repl.waitFor('\n41\n> ');
    await repl.type('40 + ');
    await repl.waitFor('Uncaught Error: timer 1');
    await repl.waitFor('\n> 40 + ');
    await repl.type('2\r');
    await repl.waitFor('\n42\n> ');

    await repl.type('for (const n of [ 1, undefined ]) Promise.reject(n); 43\r');
    await repl.waitFor('\n43\n> ');
    await repl.waitFor('Uncaught 1\n');
    await repl.waitFor('Uncaught undefined\n> ');

    // The command prints the first one itself, and the other two are handled.
    const start = repl.output.length;

    await repl.type('await Promise.reject(new Error("awaited " + 1))\r');
    await repl.waitFor('Error: awaited 1');
    await repl.waitFor('\n> ');
    await repl.type('Promise.reject(new Error("caught")).catch(() => {}); 44\r');
    await repl.waitFor('\n44\n> ');
    await repl.type('const p = Promise.reject(new Error("later")); await 1; p.catch(() => {}); 45\r');
    await repl.waitFor('\n45\n> ');

    await repl.type('.quit\r');
    assert.eq(await repl.wait(), 0);
    assert.notOk(repl.output.slice(start).includes('Uncaught'), repl.output);
});
