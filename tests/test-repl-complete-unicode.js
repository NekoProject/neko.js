import assert from 'neko:assert';

import { withRepl } from './helpers/terminal.js';


await withRepl(async repl => {
    await repl.type('var größe = { höhe: 5 }\r');
    await repl.waitFor('\n> ');
    await repl.type('größe.hö\t');
    await repl.waitFor('größe.höhe');
    await repl.type('\r');
    await repl.waitFor('\n5\n> ');
    await repl.type('\x04');
    assert.eq(await repl.wait(), 0);
});
