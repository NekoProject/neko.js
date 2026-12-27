import assert from 'neko:assert';

import { withRepl } from './helpers/terminal.js';


await withRepl(async repl => {
    await repl.type('function f() {\r');
    await repl.waitFor('{  ... ');
    await repl.type('return 1;\r');
    await repl.waitFor('{  ... ');
    await repl.type('\x03');
    await repl.waitFor('\n> ');
    await repl.type('2+3\r');
    await repl.waitFor('2+3\n5\n> ');

    // It also cancels what was typed on the current line.
    await repl.type('[1,\r');
    await repl.waitFor('[  ... ');
    await repl.type('2');
    await repl.waitFor('2');
    await repl.type('\x03');
    await repl.waitFor('\n> ');
    await repl.type('typeof f\r');
    await repl.waitFor("typeof f\n'undefined'\n> ");

    await repl.type('\x04');
    assert.eq(await repl.wait(), 0);
});
