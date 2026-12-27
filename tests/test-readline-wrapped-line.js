import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';
import { Screen } from './helpers/screen.js';


if (neko.env.TJS_GC_STRESS) {
    // Each key takes about a second then.
    neko.exit(0);
}

const stopWatching = watchReads();
const columns = 12;
const line = 'abcdefghijklmnopqrstuvwxyz';
const lineRows = [ '? abcdefghij', 'klmnopqrstuv', 'wxyz' ];

/**
 * Asks for a line, presses keys and compares what is on the terminal then.
 */
async function check(keys, rows, { history = [], ...options } = {}) {
    const screen = new Screen(columns);
    const { rl, type } = createTestInterface({
        terminal: true,
        output: screen.output,
        onInterrupt() {},
        ...options
    });

    rl.history = history;
    rl.question('? ').then(answer => rl.write(`got ${answer.length}\n`));

    for (const key of keys) {
        type(key);
        await new Promise(resolve => setTimeout(resolve, 0));
    }

    assert.deepEqual(screen.rows, rows, `after ${JSON.stringify(keys)}`);

    return { rl, screen };
}

// What comes after the line is written below all of its rows, wherever the cursor was.
await check([ line, '\x01', '\r' ], [ ...lineRows, 'got 26', '' ]);
await check([ line, '\x01', '\x03' ], [ ...lineRows, '?' ]);
await check([ line, '\x01', '\x04' ], [ ...lineRows, 'got 26', '' ], { multiline: true });

// The search takes the place of all rows, with and without a match, and gives them back.
const match = [ '(reverse-i-s', "earch)`fi':", 'first' ];

await check([ line, '\x12', 'f', 'i' ], match, { history: [ 'first' ] });
await check([ line, '\x01', '\x12', 'f', 'i' ], match, { history: [ 'first' ] });
await check([ line, '\x12', 'f', 'i', '\x07' ], lineRows, { history: [ 'first' ] });
await check([ line, '\x12', 'f', 'i', '\r' ], [ '? first', 'got 5', '' ], { history: [ 'first' ] });

// The candidates of a completion are listed below the line, too.
const completer = () => ({ completions: [ 'one', 'two' ] });

await check([ line, '\x01', '\t' ], [ ...lineRows, 'one  two', ...lineRows ], { completer });

// An entry of the history can have several lines.
const history = [ 'one\ntwo two two two' ];
const historyRows = [ '? one', 'two two two', 'two' ];

await check([ '\x1b[A' ], historyRows, { history });
await check([ '\x1b[A', '\x01', '\r' ], [ ...historyRows, 'got 19', '' ], { history });
await check([ '\x1b[A', '\x1b[B' ], [ '?' ], { history });

// clearLine() removes all rows of the line, but not what the program wrote above it.
const { rl, screen } = await check([ line ], lineRows);

for (const message of [ 'one', 'two' ]) {
    rl.clearLine();
    rl.write(`${message}\n`);
}

rl.write('three');
rl.moveCursor(-4);
rl.write('H');
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(screen.rows, [ 'one', 'two', 'tHree' ]);

stopWatching();
