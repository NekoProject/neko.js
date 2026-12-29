import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// The other microtasks still run in their order, and all of them before the next timer, although
// that is already due.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    addEventListener('error', event => {
        event.preventDefault();
        console.log('handled ' + event.message);
    });
    setTimeout(() => {
        for (const n of [ 1, 2, 3, 4, 5 ]) {
            queueMicrotask(() => {
                if (n % 2 === 0) {
                    throw new Error(n);
                }

                console.log(n);
            });
        }
    }, 1);
    setTimeout(() => console.log('next timer'), 1);

    const start = performance.now();

    while (performance.now() - start < 5) {
        // Both timers are due after this.
    }
` ]);

assert.eq(stderr, '');
assert.eq(stdout, '1\nhandled 2\n3\nhandled 4\n5\nnext timer');
assert.eq(status.exit_status, 0);
