import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();
const history = [ 'first 🚀', 'ab', 'a😀', 'second' ];

// What is typed, where Ctrl-R (\x12) starts a search in the history, and the line afterwards.
const cases = [
    // All these emoji start with the same UTF-16 code unit.
    [ '\x12😁\x7f', 'second' ],
    [ '\x12😁\x08', 'second' ],
    [ '\x12a😁\x7fb', 'ab' ],
    [ '\x12😀😁\x7f\x7f', 'second' ],
    [ '\x12ax\x7fb', 'ab' ],
    // Backspace without a search term ends the search and brings back what was typed before it.
    [ 'typed\x12😁\x7f\x7f!', 'typed!' ],
];

for (const [ keys, expected ] of cases) {
    const { rl, type } = createTestInterface({ terminal: true });

    rl.history = [ ...history ];

    const line = rl.readline();

    type(`${keys}\r`);
    assert.eq(await line, expected, `line after ${JSON.stringify(keys)}`);
    rl.close();
}

stopWatching();
