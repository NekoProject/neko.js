import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// The microtask runs while the 'error' event of the timer is dispatched. Its error is not one of the
// 'error' listener, so it gets an event, too.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    addEventListener('error', event => {
        event.preventDefault();
        console.log('handled ' + event.message);
    });

    // Whether the 'error' event of the timer is still dispatched.
    addEventListener('error', event => console.log('second listener ' + event.message));

    setTimeout(() => {
        const target = new EventTarget();

        target.addEventListener('x', () => {
            throw new Error('microtask');
        });
        queueMicrotask(() => target.dispatchEvent(new Event('x')));

        throw new Error('timer');
    });
` ]);

assert.eq(stderr, '');
assert.eq(stdout, 'handled timer\nhandled microtask\nsecond listener microtask\nsecond listener timer');
assert.eq(status.exit_status, 0);
