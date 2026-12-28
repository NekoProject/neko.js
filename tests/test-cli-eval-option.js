import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

const run = (...args) => runProgram([ neko.exePath, ...args ], { stdin: 'ignore' });

for (const args of [
    [ '-e', 'console.log(1 + 1)' ],
    [ '--eval', 'console.log(1 + 1)' ],
    [ '--eval=console.log(1 + 1)' ],
    [ '-e', 'console.log("first")', '-e', 'console.log(1 + 1)' ],
    [ '-e', 'console.log(1 + 1)', 'run', 'missing.js' ],
]) {
    const { status, stdout, stderr } = await run(...args);

    assert.eq(stdout, '2', `${args.join(' ')} evaluates the expression, stderr: ${stderr}`);
    assert.eq(status.exit_status, 0);
}

const exit = await run('-e', 'neko.exit(3)');

assert.eq(exit.status.exit_status, 3);
assert.eq(exit.status.term_signal, null);

for (const args of [ [ '-e' ], [ '--eval' ], [ '-e', '' ], [ '--no-eval' ] ]) {
    const { status, stdout, stderr } = await run(...args);

    assert.ok(stderr.includes('Usage: '), `${args.join(' ')} prints how to use it, stderr: ${stderr}`);
    assert.eq(stdout, '');
    assert.eq(status.exit_status, 1);
}
