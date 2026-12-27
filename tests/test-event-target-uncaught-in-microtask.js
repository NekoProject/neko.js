import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// If a microtask dispatched the event, which goes for the whole program too, then the
// other microtasks still run, as in Node.js.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    const target = new EventTarget();

    target.addEventListener('x', () => {
        throw new Error('from the listener');
    });
    setTimeout(() => console.log('timer'));
    target.dispatchEvent(new Event('x'));
    await null;
    console.log('after await');
    await new Promise(resolve => setTimeout(resolve));
    console.log('after a timer');
` ]);

assert.eq(stdout, 'after await');
assert.ok(stderr.startsWith('Error: from the listener\n'), stderr);
assert.eq(status.exit_status, 1);
