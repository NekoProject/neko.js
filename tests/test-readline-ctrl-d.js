import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();

// Ctrl-D on an empty line ends the input for good, as in Node.js.
const { input, rl, type } = createTestInterface({ terminal: true });
const first = rl.readline();

type('one\r\x04ignored\r');
assert.eq(await first, 'one');
assert.eq(await rl.readline(), null);
assert.eq(await rl.readline(), null);
assert.eq(input.locked, false);
rl.close();

// With multiline, it first submits what was typed.
const multiline = createTestInterface({ terminal: true, multiline: true });
const text = multiline.rl.readline();

multiline.type('one\rtwo\x04');
assert.eq(await text, 'one\ntwo');

const end = multiline.rl.readline();

multiline.type('\x04');
assert.eq(await end, null);
assert.eq(await multiline.rl.readline(), null);
multiline.rl.close();

stopWatching();
