import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// The second microtask runs while the 'error' event of the first one is dispatched. Its error is not
// one of the 'error' listener, so it gets an event, too.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    addEventListener('error', event => {
        event.preventDefault();
        console.log('handled ' + event.message);
    });

    for (const name of [ 'first', 'second' ]) {
        const target = new EventTarget();

        target.addEventListener('x', () => {
            throw new Error(name);
        });
        queueMicrotask(() => target.dispatchEvent(new Event('x')));
    }
` ]);

assert.eq(stderr, '');
assert.eq(stdout, 'handled first\nhandled second');
assert.eq(status.exit_status, 0);
