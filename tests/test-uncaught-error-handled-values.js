import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// Anything can be thrown, also what can't be converted to a string.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    const values = [ undefined, null, 'text', Symbol('symbol'), Object.create(null) ];
    let next = 0;

    addEventListener('error', event => {
        event.preventDefault();
        console.log(event.error === values[next++], JSON.stringify(event.message));
    });

    for (const value of values) {
        queueMicrotask(() => {
            throw value;
        });
    }
` ]);

assert.eq(stderr, '');
assert.eq(stdout.split('\n'), [ 'true "undefined"', 'true "null"', 'true "text"', 'true "Symbol(symbol)"', 'true ""' ]);
assert.eq(status.exit_status, 0);
