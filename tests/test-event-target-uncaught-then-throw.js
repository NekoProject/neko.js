import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// The caller of dispatchEvent() throws before the exception of the listener counts.
const { status, stderr } = await runProgram([ neko.exePath, 'eval', `
    const target = new EventTarget();

    target.addEventListener('x', () => {
        throw new Error('from the listener');
    });
    setTimeout(() => {
        target.dispatchEvent(new Event('x'));
        throw new Error('from the caller');
    });
` ]);

assert.ok(stderr.startsWith('Error: from the caller\n'), stderr);
assert.ok(!stderr.includes('from the listener'), stderr);
assert.eq(status.exit_status, 1);
