import assert from 'neko:assert';

import { createTestInterface, watchReads } from './helpers/readline-input.js';


const stopWatching = watchReads();

globalThis.addEventListener('unhandledrejection', event => {
    assert.fail(`unhandled rejection: ${event.reason}`);
});

function settle(promise) {
    return promise.then(value => ({ value }), error => ({ error }));
}

async function iterate(rl) {
    for await (const line of rl) {
        assert.fail(`unexpected line ${line}`);
    }
}

for (const terminal of [ false, true ]) {
    // The error comes while a line is awaited.
    const { controller, input, rl } = createTestInterface({ terminal });
    const answer = settle(rl.question('? '));
    const error = new Error('failed');

    controller.error(error);
    assert.is((await answer).error, error);
    assert.is((await settle(rl.readline())).error, error);
    assert.is((await settle(iterate(rl))).error, error);
    assert.eq(input.locked, false);
    rl.close();
    assert.eq(await rl.readline(), null);

    // Nobody waits for a line when it comes.
    const early = createTestInterface({ terminal });

    early.type('one\ntwo\n');
    await new Promise(resolve => setTimeout(resolve, 10));
    early.controller.error(undefined);
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.eq(await early.rl.readline(), 'one');
    assert.eq(await early.rl.readline(), 'two');
    assert.deepEqual(await settle(early.rl.readline()), { error: undefined });
    early.rl.close();
}

stopWatching();
