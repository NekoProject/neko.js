import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// As in Node.js, neko.exit() comes first as well.
const { status, stderr } = await runProgram([ neko.exePath, 'eval', `
    const target = new EventTarget();

    target.addEventListener('x', () => {
        throw new Error('from the listener');
    });
    target.dispatchEvent(new Event('x'));
    neko.exit(0);
` ]);

assert.eq(stderr, '');
assert.eq(status.exit_status, 0);
