import assert from 'neko:assert';
import path from 'neko:path';
import { Database } from 'neko:sqlite';

import { withRepl } from './helpers/terminal.js';


function readHistory(home) {
    using db = new Database(path.join(home, 'history.db'));

    return db.prepare('SELECT entry FROM history ORDER BY rowid').all().map(row => row.entry);
}

await withRepl(async (repl, home) => {
    await repl.type('222+1\r');
    await repl.waitFor('\n223\n> ');
    await repl.type('neko.exit(3)\r');
    assert.eq(await repl.wait(), 3);
    assert.deepEqual(readHistory(home), [ '222+1', 'neko.exit(3)' ]);
});

await withRepl(async (repl, home) => {
    await repl.type('222+1\r');
    await repl.waitFor('\n223\n> ');
    await repl.hangUp();
    await repl.wait();
    assert.deepEqual(readHistory(home), [ '222+1' ]);
});
