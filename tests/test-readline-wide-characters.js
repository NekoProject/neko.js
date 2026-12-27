import assert from 'neko:assert';

import { createTestInterface } from './helpers/readline-input.js';
import { Screen } from './helpers/screen.js';


const columns = 12;
const keys = [
    ...'你好, 世界!',
    // Home, a narrow character that pushes a wide one to the next row, End
    '\x01', 'a', '\x05',
    // Three times Left, Backspace, Delete
    '\x1b[D', '\x1b[D', '\x1b[D', '\x7f', '\x1b[3~',
    // The rest of the line away and back again
    '\x0b', '\x19',
    ...'😀ＡＢ',
    // A mark on its own, for a character that is on the screen already, and one before it
    'e', '\u0301', '\x1b[D', 'x', '\x05',
    // An entry of the history that takes several rows
    '\x1b[A', '\x01', '\x05', '\x1b[D', '\x1b[B',
    '\x15',
];

async function check(prompt, colorize) {
    const screen = new Screen(columns);
    const { rl, type } = createTestInterface({ terminal: true, output: screen.output, colorize });

    rl.history = [ '历史记录里很长的一行文字' ];
    rl.question(prompt);

    for (const key of keys) {
        type(key);
        await new Promise(resolve => setTimeout(resolve, 0));

        const message = `prompt ${JSON.stringify(prompt)}, line ${JSON.stringify(rl.line)}, key ${JSON.stringify(key)}`;

        assert.deepEqual(screen.rows, Screen.layout(columns, prompt + rl.line).rows, message);
        assert.deepEqual(screen.cursor, Screen.layout(columns, prompt + rl.line.slice(0, rl.cursor)).cursor, message);
    }

    rl.close();
}

// Not under GC stress, where each key takes about a second.
for (const prompt of neko.env.TJS_GC_STRESS ? [] : [ '? ', '你的名字: ' ]) {
    await check(prompt, null);
    await check(prompt, line => [ { text: line, style: '\x1b[31m' } ]);
}

// Candidates are listed in columns.
const screen = new Screen(20);
const { rl, type } = createTestInterface({
    terminal: true,
    output: screen.output,
    completer: () => ({ completions: [ '项目', '目录', 'one', 'two' ] })
});

rl.question('? ');
type('\t');
await new Promise(resolve => setTimeout(resolve, 0));
assert.deepEqual(screen.rows, [ '?', '项目  one', '目录  two', '?' ]);
rl.close();
