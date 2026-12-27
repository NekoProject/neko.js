import assert from 'neko:assert';

import { createTestInterface } from './helpers/readline-input.js';
import { Screen } from './helpers/screen.js';


const columns = 12;
const keys = [
    ...'hello world!',
    // Home, Right, Right
    '\x01', '\x1b[C', '\x1b[C',
    ...'xyz',
    // End, Backspace, Left, Delete
    '\x05', '\x7f', '\x1b[D', '\x1b[3~',
    // One word back, the rest of the line away and back again
    '\x1bb', '\x0b', '\x19',
    // A line of two rows from the history, and back
    '\x1b[A', '\x01', '\x05', '\x1b[B',
    // The whole line away
    '\x15',
];
const prompts = [
    '? ',
    '',
    // Has as many columns as the terminal.
    'What is it? ',
    '\x1b[1m\x1b[32mname:\x1b[0m ',
    'A question\nin two lines: ',
];

function rowsOf(text) {
    return Array.from({ length: Math.floor(text.length / columns) + 1 },
        (_, row) => text.slice(row * columns, (row + 1) * columns).trimEnd());
}

async function check(prompt, colorize) {
    const screen = new Screen(columns);
    const { rl, type } = createTestInterface({ terminal: true, output: screen.output, colorize });

    rl.history = [ 'from the history' ];
    rl.question(prompt);

    // eslint-disable-next-line no-control-regex
    const promptLines = prompt.replace(/\x1b\[\d+m/g, '').split('\n');
    const lastLine = promptLines.pop();
    const before = promptLines.flatMap(rowsOf);

    for (const key of keys) {
        type(key);
        await new Promise(resolve => setTimeout(resolve, 0));

        const position = lastLine.length + rl.cursor;
        const cursor = { row: before.length + Math.floor(position / columns), column: position % columns };
        const message = `prompt ${JSON.stringify(prompt)}, line ${JSON.stringify(rl.line)}, key ${JSON.stringify(key)}`;

        assert.deepEqual(screen.rows, [ ...before, ...rowsOf(lastLine + rl.line) ], message);
        assert.deepEqual(screen.cursor, cursor, message);
    }

    rl.close();
}

// Not under GC stress, where each key takes about a second.
for (const prompt of neko.env.TJS_GC_STRESS ? [] : prompts) {
    await check(prompt, null);
    await check(prompt, line => [ { text: line, style: '\x1b[31m' } ]);
}
