import assert from 'neko:assert';

import { withRepl } from './helpers/terminal.js';


const hint = '\n(Press Ctrl-C again to quit)\n> ';

await withRepl(async repl => {
    // Only a Ctrl-C that had nothing to cancel counts.
    await repl.type('1+\x03');
    await repl.waitFor('\n> ');
    await repl.type('\x03');
    await repl.waitFor(hint);

    await repl.type('2+3\r');
    await repl.waitFor('5\n> ');
    await repl.type('\x03');
    await repl.waitFor(hint);

    await repl.type('\x03');
    assert.eq(await repl.wait(), 0);
});

await withRepl(async repl => {
    // It is the only way out of a command that never finishes.
    await repl.type('await new Promise(() => {})\r');
    await repl.waitFor('{})\n');
    await repl.type('\x03');
    await repl.waitFor('\n(Press Ctrl-C again to quit)\n');
    await repl.type('\x03');
    assert.eq(await repl.wait(), 0);
});
