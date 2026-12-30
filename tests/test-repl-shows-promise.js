import assert from 'neko:assert';

import { withRepl } from './helpers/terminal.js';

await withRepl(async repl => {
    const commands = [
        [ 'Promise.resolve(40 + 2)', 'Promise { 42 }' ],
        [ 'new Promise(() => {})', 'Promise { <pending> }' ],
        [ 'Promise.reject(40 + 3)', 'Promise { <rejected> 43 }' ],
        [ 'await Promise.resolve(40 + 4)', '44' ],
    ];

    for (const [ command, shown ] of commands) {
        await repl.type(`${command}\r`);
        await repl.waitFor(`\n${shown}\n`);
    }

    await repl.type('.quit\r');
    assert.eq(await repl.wait(), 0);
});
