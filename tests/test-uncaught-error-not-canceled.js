import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// A listener that only looks at the error does not keep the program running.
const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
    addEventListener('error', event => console.log('saw ' + event.message));
    setTimeout(() => {
        setTimeout(() => console.log('next timer'));

        throw new Error('from a timer');
    });
` ]);

assert.eq(stdout, 'saw from a timer');
assert.eq(stderr.match(/^.*Error: .*$/gm), [ 'Error: from a timer' ]);
assert.eq(status.exit_status, 1);
