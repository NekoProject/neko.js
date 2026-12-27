import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();

const { rl, type } = createTestInterface({ terminal: true, historySize: 0 });
const first = rl.readline();

type('one\r');
assert.eq(await first, 'one');
rl.addHistoryEntry('two');
assert.deepEqual(rl.history, []);

const second = rl.readline();

type('three\x1b[A\r');
assert.eq(await second, 'three');
assert.deepEqual(rl.history, []);

// A history that the program sets itself can be used, as in Node.js, but does not grow.
rl.history = [ 'set' ];

const third = rl.readline();

type('\x1b[A here\r');
assert.eq(await third, 'set here');
assert.deepEqual(rl.history, [ 'set' ]);
rl.close();

stopWatching();
