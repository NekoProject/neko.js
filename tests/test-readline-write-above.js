import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';
import { Screen } from './helpers/screen.js';


if (neko.env.TJS_GC_STRESS) {
    // Each key takes about a second then.
    neko.exit(0);
}

const stopWatching = watchReads();
const columns = 12;
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * Asks for a line, presses keys, writes a message above it and compares what is on the terminal.
 */
async function check(keys, message, rows, cursor, { history = [], after = [], ...options } = {}) {
    const screen = new Screen(columns);
    const { rl, type } = createTestInterface({ terminal: true, output: screen.output, ...options });

    rl.history = history;
    rl.question('? ').then(answer => rl.write(`got ${answer}\n`));

    for (const key of keys) {
        type(key);
        await settle();
    }

    rl.writeAbove(message);

    for (const key of after) {
        await settle();
        type(key);
    }

    await settle();
    assert.deepEqual(screen.rows, rows, `after ${JSON.stringify(keys)}`);

    if (cursor) {
        assert.deepEqual(screen.cursor, cursor, `cursor after ${JSON.stringify(keys)}`);
    }

    return { rl, screen, type };
}

// The line and its cursor move below the message, which gets a line of its own.
await check([], 'hello', [ 'hello', '?' ], { row: 1, column: 2 });
await check([ 'abc', '\x1b[D' ], 'one\ntwo\n', [ 'one', 'two', '? abc' ], { row: 2, column: 4 });
await check([ 'abc', '\x1b[D' ], 'hello', [ 'hello', '? abXc' ], { row: 1, column: 5 }, { after: [ 'X' ] });

// All rows of a long line move.
const long = 'abcdefghijklmnopqrstuvwxyz';
const longRows = [ '? abcdefghij', 'klmnopqrstuv', 'wxyz' ];

await check([ long ], 'hello', [ 'hello', ...longRows ], { row: 3, column: 4 });
await check([ long, '\x01' ], 'hello', [ 'hello', ...longRows ], { row: 1, column: 2 });

// So does a search, which goes on.
await check([ '\x12', 'f' ], 'hello', [ 'hello', '? first', 'got first', '' ], null, {
    history: [ 'first' ],
    after: [ 'i', '\r' ],
});

// And the second line of the multiline mode, with its own prompt.
await check([ 'a', '\r', 'b' ], 'hello', [ '? a', 'hello', '... b' ], { row: 2, column: 5 }, { multiline: true });
await check([ '\r', 'b' ], 'hello', [ '?', 'hello', '... b' ], { row: 2, column: 5 }, { multiline: true });

// Without a prompt it is written like any other text.
const { rl, screen } = await check([ 'a', '\r' ], 'hello', [ '? a', 'got a', 'hello', '' ]);

rl.close();
rl.writeAbove('closed');
await settle();
assert.deepEqual(screen.rows, [ '? a', 'got a', 'hello', '' ]);

stopWatching();
