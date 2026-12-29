import assert from 'neko:assert';

import { createTestInterface } from './helpers/readline-input.js';
import { Screen } from './helpers/screen.js';


if (neko.env.TJS_GC_STRESS) {
    // Each key takes about a second then.
    neko.exit(0);
}

const prompts = [
    '? ',
    '',
    // Fills its rows with 12 columns and with 6.
    'What is it? ',
    '\x1b[1mA question\nin two lines:\x1b[0m ',
];
const lines = [
    '',
    'abcdefghijklmnopqrstuv',
    '你好,世界一二三四五六七',
    'one\ntwo two two two',
];
const cursors = {
    end: '\x05',
    start: '\x01',
    middle: `\x01${'\x1b[C'.repeat(10)}`,
    // Before the first line break. Together with a prompt of 12 columns, that fills rows of 5.
    third: `\x01${'\x1b[C'.repeat(3)}`,
};
const widths = [ 24, 12, 6, 5, 6, 40, 8, 13 ];
// Does nothing, but the interface looks at the width of the terminal before each key.
const noKey = '\x1b[Z';

async function check(prompt, line, cursor, above, colorize) {
    const screen = new Screen(12);
    const { rl, type } = createTestInterface({ terminal: true, output: screen.output, colorize });
    // eslint-disable-next-line no-control-regex
    const before = above + prompt.replace(/\x1b\[\d+m/g, '');

    async function press(key, message) {
        type(key);
        await new Promise(resolve => setTimeout(resolve, 0));

        const where = `${message}, ${JSON.stringify({ prompt, line, cursor, above, colorize: !!colorize })}`;
        const expected = Screen.layout(screen.output.width, before + rl.line);

        // A row that is only there for the cursor.
        assert.eq(screen.rows.join('\n').trimEnd(), expected.rows.join('\n').trimEnd(), where);
        assert.deepEqual(screen.cursor,
            Screen.layout(screen.output.width, before + rl.line.slice(0, rl.cursor)).cursor, where);
    }

    rl.history = [ line ];
    rl.write(above);
    rl.question(prompt);
    await press(`\x1b[A${cursors[cursor]}`, 'at first');

    for (const width of widths) {
        screen.resize(width);
        await press(noKey, `with ${width} columns`);
    }

    // The keys that are pressed right after the change don't go to the wrong place.
    for (const width of widths) {
        screen.resize(width);
        await press('x', `typing with ${width} columns`);
    }

    rl.close();
}

// Every pair of a prompt, a line and a cursor, but not all combinations: each key waits for a timer,
// which takes about 15 ms on Windows.
for (const [ i, line ] of lines.entries()) {
    for (const [ j, cursor ] of Object.keys(cursors).entries()) {
        const colorize = j % 2 ? text => [ { text, style: '\x1b[31m' } ] : null;

        await check(prompts[(i + j) % prompts.length], line, cursor, i % 2 ? 'above\n' : '', colorize);
    }
}

// The search has a prompt of its own.
const screen = new Screen(40);
const { rl, type } = createTestInterface({ terminal: true, output: screen.output });

rl.history = [ 'first' ];
rl.question('? ');
type('\x12fi');
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(screen.rows, [ "(reverse-i-search)`fi': first" ]);
screen.resize(20);
// Not the whole key, which would end the search.
type(noKey[0]);
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(screen.rows, [ '(reverse-i-search)`f', "i': first" ]);
rl.close();
