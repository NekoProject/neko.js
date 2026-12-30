import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();
const undo = '\x1f';
const redo = '\x1e';

// What is typed before Tab, the candidates, the keys after it, and the line afterwards.
const cases = [
    [ '', [ '😀' ], undo, '' ],
    [ 'x', [ 'x😀' ], undo, 'x' ],
    [ 'co', [ 'console' ], undo, 'co' ],
    [ 'co', [ 'console' ], undo + undo, 'c' ],
    [ 'co', [ 'console' ], undo + redo, 'console' ],
    [ 'c', [ 'console', 'const' ], undo, 'c' ],
    // Tab that inserts nothing leaves nothing to undo.
    [ 'ab', [ 'ab', 'abc' ], undo, 'a' ],
    // What is typed can be longer than what the candidates have in common.
    [ 'ab', [ 'Abc', 'abd' ], '', 'ab' ],
    [ 'ab', [ 'Abc', 'abd' ], undo, 'a' ],
];

for (const [ substring, completions, keys, expected ] of cases) {
    const { rl, type } = createTestInterface({
        terminal: true,
        completer: () => ({ completions, substring }),
    });
    const line = rl.readline();

    type(`${substring}\t`);
    await new Promise(resolve => setTimeout(resolve, 0));

    // The | is typed where the cursor is afterwards.
    type(`${keys}|\r`);
    assert.eq(await line, `${expected}|`, `${JSON.stringify(keys)} after Tab with ${JSON.stringify(completions)}`);
    rl.close();
}

stopWatching();
