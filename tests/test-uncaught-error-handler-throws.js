import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// The error of an 'error' listener gets no event of its own. It ends the program, unless the first
// error does.
for (const [ prevent, expected ] of [ [ true, 'Error: from the listener' ], [ false, 'Error: from a timer' ] ]) {
    const { status, stdout, stderr } = await runProgram([ neko.exePath, 'eval', `
        addEventListener('error', event => {
            console.log('saw ' + event.message);

            if (${prevent}) {
                event.preventDefault();
            }

            throw new Error('from the listener');
        });
        setTimeout(() => {
            setTimeout(() => console.log('next timer'));

            throw new Error('from a timer');
        });
    ` ]);

    assert.eq(stdout, 'saw from a timer');
    assert.eq(stderr.match(/^.*Error: .*$/gm), [ expected ]);
    assert.eq(status.exit_status, 1);
}
