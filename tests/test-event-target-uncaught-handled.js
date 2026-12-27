import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// A global 'error' listener can handle it, and the program goes on.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    addEventListener('error', event => {
        event.preventDefault();
        console.log('handled ' + event.message);
    });

    const target = new EventTarget();

    target.addEventListener('x', () => {
        throw new Error('from the listener');
    });
    target.dispatchEvent(new Event('x'));
    setTimeout(() => console.log('timer'));
` ]);

assert.eq(stderr, '');
assert.eq(stdout, 'handled from the listener\ntimer');
assert.eq(status.exit_status, 0);
