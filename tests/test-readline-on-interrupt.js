import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';
import { Screen } from './helpers/screen.js';


const stopWatching = watchReads();

const screen = new Screen(40);
const canceled = [];
const { rl, type } = createTestInterface({
    terminal: true,
    output: screen.output,
    onInterrupt(line) {
        assert.eq(rl.line, '');
        canceled.push(line);

        if (line === 'close') {
            rl.close();
        }

        return line === 'prompt' ? 'new? ' : undefined;
    }
});
const first = rl.question('first? ');

// The same question goes on, with its prompt or with the one that is returned.
type('one\x03prompt\x03two\r');
assert.eq(await first, 'two');
assert.deepEqual(canceled, [ 'one', 'prompt' ]);

const second = rl.question('second? ');

type('close\x03');
assert.eq(await second, null);
assert.deepEqual(canceled, [ 'one', 'prompt', 'close' ]);
await new Promise(resolve => setTimeout(resolve, 10));
assert.deepEqual(screen.rows, [ 'first? one', 'first? prompt', 'new? two', 'second? close', '' ]);

stopWatching();
