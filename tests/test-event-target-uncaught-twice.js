import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// Every listener runs, but the first exception is what ends the program.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    const target = new EventTarget();

    for (const name of [ 'first', 'second' ]) {
        target.addEventListener('x', () => {
            console.log(name);
            throw new Error(name + ' error');
        });
    }

    target.dispatchEvent(new Event('x'));
` ]);

assert.eq(stdout, 'first\nsecond');
assert.ok(stderr.startsWith('Error: first error\n'), stderr);
assert.ok(!stderr.includes('second error'), stderr);
assert.eq(status.exit_status, 1);
