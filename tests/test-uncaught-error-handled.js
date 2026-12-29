import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// As in Node.js after an 'uncaughtException' listener, the program goes on.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    addEventListener('error', event => {
        event.preventDefault();
        console.log('handled ' + event.message + ', ' + event.error.name);
    });
    setTimeout(() => {
        setTimeout(() => console.log('next timer'));

        throw new RangeError('from a timer');
    });
` ]);

assert.eq(stderr, '');
assert.eq(stdout, 'handled from a timer, RangeError\nnext timer');
assert.eq(status.exit_status, 0);
