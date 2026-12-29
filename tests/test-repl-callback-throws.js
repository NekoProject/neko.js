import assert from 'neko:assert';

import { withRepl } from './helpers/terminal.js';

// An error that comes after its command does not end the session either, and what is being typed
// stays below it.
await withRepl(async repl => {
    await repl.type('setTimeout(() => { throw new Error("timer " + 1); }, 200);\r');
    await repl.waitFor('\n> ');
    await repl.type('40 + ');
    await repl.waitFor('Uncaught Error: timer 1');
    await repl.waitFor('\n> 40 + ');
    await repl.type('2\r');
    await repl.waitFor('\n42\n> ');

    await repl.type('for (const n of [ 1, 2 ]) queueMicrotask(() => { throw "microtask " + n; });\r');
    await repl.waitFor('Uncaught \'microtask 1\'');
    await repl.waitFor('Uncaught \'microtask 2\'');
    await repl.waitFor('\n> ');

    // Neither can be converted to a string, and the second one can't even be inspected.
    await repl.type('setTimeout(() => { throw Object.create(null); });\r');
    await repl.waitFor('Uncaught {}\n> ');
    await repl.type('setTimeout(() => { throw new Proxy({}, { get() { throw 1; }, getPrototypeOf() { throw 1; } }); });\r');
    await repl.waitFor('Uncaught (');
    await repl.waitFor('\n> ');

    await repl.type('.quit\r');
    assert.eq(await repl.wait(), 0);
});
