import assert from 'neko:assert';

import { withRepl } from './helpers/terminal.js';

// An error of an event listener ends a program, but not the session of a REPL.
await withRepl(async repl => {
    await repl.type('const target = new EventTarget();\r');
    await repl.waitFor('\n> ');
    await repl.type('target.addEventListener("x", () => { throw new Error("listener " + 1); });\r');
    await repl.waitFor('\n> ');
    await repl.type('target.dispatchEvent(new Event("x"));\r');
    await repl.waitFor('Error: listener 1');
    await repl.type('"still " + "here"\r');
    await repl.waitFor('still here');
    await repl.type('.quit\r');
    assert.eq(await repl.wait(), 0);
});
