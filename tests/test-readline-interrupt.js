import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();

// Ctrl-C cancels the lines before the current one, too.
const multiline = createTestInterface({ terminal: true, multiline: true, onInterrupt() {} });
const text = multiline.rl.readline();

multiline.type('one\rtwo\x03three\x04');
assert.eq(await text, 'three');
multiline.rl.close();

// The line that Up leaves unfinished comes back with Down, but is not part of the history.
const { rl, type } = createTestInterface({ terminal: true, onInterrupt() {} });
const first = rl.readline();

type('one\r');
await first;

const second = rl.readline();

type('unfinished\x1b[A\x1b[B line\x1b[A\x03\x1b[B\x1b[Btwo\r');
assert.eq(await second, 'two');
assert.deepEqual(rl.history, [ 'one', 'two' ]);

// Up starts at the end again after a line that the history already has.
const third = rl.readline();

type('\x1b[A\r');
assert.eq(await third, 'two');

const fourth = rl.readline();

type('\x1b[A\r');
assert.eq(await fourth, 'two');
assert.deepEqual(rl.history, [ 'one', 'two' ]);
rl.close();

stopWatching();
