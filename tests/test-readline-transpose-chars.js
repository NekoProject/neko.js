import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();
const left = '\x1b[D';

// What is typed before Ctrl-T, and the line afterwards with | for the cursor.
const cases = [
    [ 'ab', 'ba|' ],
    [ 'a😀', '😀a|' ],
    [ '😀a', 'a😀|' ],
    [ '😀🚀', '🚀😀|' ],
    [ `a😀b${left}`, 'ab😀|' ],
    [ `a😀b${left}${left}`, '😀a|b' ],
    // Without two characters to swap, nothing changes.
    [ '😀', '😀|' ],
    [ `😀a${left}${left}`, '|😀a' ],
];

for (const [ keys, expected ] of cases) {
    const { rl, type } = createTestInterface({ terminal: true });
    const line = rl.readline();

    // The | is typed where Ctrl-T leaves the cursor.
    type(`${keys}\x14|\r`);
    assert.eq(await line, expected, `Ctrl-T after ${JSON.stringify(keys)}`);
    rl.close();
}

stopWatching();
