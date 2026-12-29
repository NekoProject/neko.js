import assert from 'neko:assert';

import { TerminalProcess, canUseTerminal } from './helpers/terminal.js';

// A REPL that can't print anything ends with that error. It must not try forever to print it.
const program = `
    const repl = neko.spawn([ neko.exePath ], { stdin: 'inherit', stdout: 'pipe', stderr: 'pipe' });

    await repl.stdout.cancel();

    const errors = await new Response(repl.stderr).text();
    const { exit_status } = await repl.wait();

    console.log(errors);
    console.log('REPL ended with', exit_status);
`;

if (canUseTerminal && !neko.env.TJS_GC_STRESS) {
    const home = await neko.makeTempDir('test-repl-XXXXXX');

    try {
        const terminal = new TerminalProcess([ 'eval', program ], { env: { NEKO_HOME: home } });

        await terminal.waitFor('EPIPE');
        await terminal.waitFor('REPL ended with 1');
        assert.eq(await terminal.wait(), 0);
    } finally {
        await neko.remove(home);
    }
}
