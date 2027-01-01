import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();
const undo = '\x1f';
const redo = '\x1e';
const ctrlC = '\x03';
const ctrlD = '\x04';

// What is typed, and the lines that are read.
const cases = [
    [ `secret\r${undo}|\r`, [ 'secret', '|' ] ],
    [ `secret${undo}\r${redo}|\r`, [ 'secre', '|' ] ],
    // What is typed in the new line can still be undone, but nothing before it.
    [ `secret\rab${undo}|\r`, [ 'secret', 'a|' ] ],
    [ `secret\rab${undo.repeat(3)}|\r`, [ 'secret', '|' ] ],
    [ `secret\rab${undo.repeat(3)}${redo.repeat(3)}|\r`, [ 'secret', 'ab|' ] ],
    // Ctrl-C starts a new line too.
    [ `secret${ctrlC}${undo}|\r`, [ '|' ] ],
    [ `secret${undo}${ctrlC}${redo}|\r`, [ '|' ] ],
    // So does Enter in multiline mode, where Ctrl-D submits.
    [ `one\r${undo}|${ctrlD}`, [ 'one\n|' ], { multiline: true } ],
    [ `one${undo}\r${redo}|${ctrlD}`, [ 'on\n|' ], { multiline: true } ],
    [ `one\rtwo${ctrlD}${undo}|${ctrlD}`, [ 'one\ntwo', '|' ], { multiline: true } ],
];

for (const [ keys, expected, options ] of cases) {
    const { rl, type } = createTestInterface({ terminal: true, onInterrupt() {}, ...options });
    const lines = [];

    type(keys);

    while (lines.length < expected.length) {
        lines.push(await rl.readline());
    }

    assert.deepEqual(lines, expected, JSON.stringify(keys));
    rl.close();
}

stopWatching();
