import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// As in Node.js, an exception of a listener that nothing handles is an uncaught one. The
// code that dispatched the event still runs to its end, and nothing after it.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    const target = new EventTarget();

    target.addEventListener('x', () => {
        throw new Error('from the listener');
    });
    setTimeout(() => {
        target.dispatchEvent(new Event('x'));
        console.log('after dispatchEvent()');
        queueMicrotask(() => console.log('microtask'));
        setTimeout(() => console.log('timer'));
    });
` ]);

assert.eq(stdout, 'after dispatchEvent()');
assert.ok(stderr.startsWith('Error: from the listener\n'), stderr);
assert.eq(status.exit_status, 1);
