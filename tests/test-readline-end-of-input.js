import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();

for (const terminal of [ false, true ]) {
    const { controller, input, rl, type } = createTestInterface({ terminal });
    const first = rl.readline();

    type('one\ntwo\nthree');
    controller.close();

    assert.eq(await first, 'one');
    assert.eq(await rl.question('? '), 'two');
    assert.eq(await rl.readline(), 'three', 'the last line needs no newline');
    assert.eq(await rl.readline(), null);
    assert.eq(await rl.readline(), null);
    assert.eq(await rl.question('? '), null);
    assert.eq(input.locked, false, 'the input is free again');

    for await (const line of rl) {
        assert.fail(`unexpected line ${line}`);
    }

    rl.close();
    assert.eq(await rl.readline(), null);

    // The end comes while a line is awaited.
    const waiting = createTestInterface({ terminal });
    const answer = waiting.rl.question('? ');

    waiting.controller.close();
    assert.eq(await answer, null);
    assert.eq(await waiting.rl.readline(), null);
    waiting.rl.close();
}

stopWatching();
