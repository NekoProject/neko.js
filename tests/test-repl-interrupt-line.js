import assert from 'neko:assert';

import { withRepl } from './helpers/terminal.js';


await withRepl(async repl => {
    await repl.type('1+');
    await repl.waitFor('1+');
    await repl.type('\x03');
    await repl.waitFor('\n> ');
    await repl.type('2+3\r');
    await repl.waitFor('2+3\n5\n> ');

    // The canceled text is not in the history either, not even after leaving the line with Up.
    await repl.type('dropped\x1b[A');
    await repl.waitFor('2+3');
    await repl.type('\x03');
    await repl.waitFor('\n> ');
    await repl.type('\x1b[B\x1b[B*7\r');
    await repl.waitFor('SyntaxError');

    await repl.type('\x04');
    assert.eq(await repl.wait(), 0);
});
