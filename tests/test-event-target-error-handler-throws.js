import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// A throwing 'error' listener is not called for its own exception, which would never
// end. That exception ends the program, and later ones are still reported.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    const target = new EventTarget();
    let calls = 0;

    addEventListener('error', event => {
        event.preventDefault();
        calls++;
        throw new Error('from the error listener');
    });
    target.addEventListener('x', () => {
        throw new Error('from the listener');
    });

    target.dispatchEvent(new Event('x'));
    console.log(calls);
    target.dispatchEvent(new Event('x'));
    console.log(calls);
` ]);

assert.eq(stdout, '1\n2');
assert.ok(stderr.startsWith('Error: from the error listener\n'), stderr);
assert.eq(status.exit_status, 1);
