// macOS drops what a terminal has not read yet when its last descriptor is closed and is
// non-blocking. That is stdin when a program exits, and neko made it non-blocking.
import assert from 'neko:assert';

import { TerminalProcess, canUseTerminal } from './helpers/terminal.js';


async function check(code, exitCode) {
    const proc = new TerminalProcess([ 'eval', `neko.stdin.isTerminal; console.log('last line'); ${code}` ], {
        slow: true,
    });

    assert.eq(await proc.wait(), exitCode);
    assert.eq(proc.output, 'last line\n');
}

if (canUseTerminal) {
    await Promise.all([ check('', 0), check('neko.exit(3)', 3) ]);
}
