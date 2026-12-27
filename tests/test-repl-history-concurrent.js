import assert from 'neko:assert';
import path from 'neko:path';
import { Database } from 'neko:sqlite';

import { TerminalProcess, withRepl } from './helpers/terminal.js';


async function evaluate(repl, expression, result) {
    await repl.type(`${expression}\r`);
    await repl.waitFor(`\n${result}\n> `);
}

await withRepl(async (first, home) => {
    const second = new TerminalProcess([], { env: { NEKO_HOME: home } });

    await second.waitFor('\n> ');
    await evaluate(first, '100+1', 101);
    await evaluate(second, '100+2', 102);
    await evaluate(first, '100+3', 103);
    await evaluate(second, '100+4', 104);
    await first.type('\x04');
    assert.eq(await first.wait(), 0);
    await evaluate(second, '100+5', 105);
    await second.type('\x04');
    assert.eq(await second.wait(), 0);

    using db = new Database(path.join(home, 'history.db'));
    const readHistory = () => db.prepare('SELECT entry FROM history ORDER BY rowid').all().map(row => row.entry);

    assert.deepEqual(readHistory(), [ '100+1', '100+2', '100+3', '100+4', '100+5' ]);

    // Each of them starts with what all others have saved, and can clear it.
    const third = new TerminalProcess([], { env: { NEKO_HOME: home } });

    await third.waitFor('\n> ');
    await third.type('\x1b[A\x1b[A\r');
    await third.waitFor('\n104\n> ');
    await third.type('.clear-history\r');
    await third.waitFor('\n> ');
    await evaluate(third, '100+6', 106);
    await third.type('\x04');
    assert.eq(await third.wait(), 0);
    assert.deepEqual(readHistory(), [ '100+6' ]);
});
