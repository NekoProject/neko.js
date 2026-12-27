import assert from 'neko:assert';
import path from 'neko:path';
import { Database } from 'neko:sqlite';

import { withRepl } from './helpers/terminal.js';


const old = Array.from({ length: 1001 }, (_, i) => String(i));

function open(home) {
    return new Database(path.join(home, 'history.db'));
}

await withRepl(async (repl, home) => {
    await repl.type('\x1b[A');
    await repl.waitFor('1000');
    await repl.type('\r');
    await repl.waitFor('\n1000\n> ');
    await repl.type('111+444\r');
    await repl.waitFor('\n555\n> ');
    await repl.type('111+444\r');
    await repl.waitFor('\n555\n> ');
    // Goes back in the history and leaves the line that was not finished.
    await repl.type('unfinished\x1b[A\r');
    await repl.waitFor('\n555\n> ');
    await repl.type('.quit\r');
    assert.eq(await repl.wait(), 0);

    using db = open(home);
    const entries = db.prepare('SELECT entry FROM history ORDER BY rowid').all().map(row => row.entry);

    assert.deepEqual(entries, [ ...old, '111+444', '.quit' ]);
}, {
    prepareHome(home) {
        using db = open(home);

        db.exec('CREATE TABLE history (entry TEXT NOT NULL)');

        const insert = db.prepare('INSERT INTO history VALUES (?)');

        db.transaction(() => old.forEach(entry => insert.run(entry)))();
    }
});
