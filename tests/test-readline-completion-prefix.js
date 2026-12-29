import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();

// What is typed before Tab, the candidates, and the line afterwards.
const cases = [
    [ 'o', [ 'one', 'only' ], 'on' ],
    [ '', [ 'one', 'two' ], '' ],
    [ '', [ '😀' ], '😀' ],
    [ '', [ '😀', '😀😁' ], '😀' ],
    [ '', [ '😀a', '😀b' ], '😀' ],
    // These emoji share the first half of their surrogate pair.
    [ '', [ '😀', '😁' ], '' ],
    [ 'a', [ 'a😀', 'a😁' ], 'a' ],
    [ '', [ 'ab😀', 'ab😁', 'ab😂' ], 'ab' ],
    [ '😀', [ '😀😀', '😀😁' ], '😀' ],
];

for (const [ substring, completions, expected ] of cases) {
    const { rl, type } = createTestInterface({
        terminal: true,
        completer: () => ({ completions, substring }),
    });
    const line = rl.readline();

    type(`${substring}\t`);
    await new Promise(resolve => setTimeout(resolve, 0));

    // The | is typed where Tab leaves the cursor.
    type('|\r');
    assert.eq(await line, `${expected}|`, `Tab with ${JSON.stringify(completions)}`);
    rl.close();
}

stopWatching();
