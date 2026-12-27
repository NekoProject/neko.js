import assert from 'neko:assert';
import path from 'neko:path';

import { TerminalProcess, canUseTerminal } from './helpers/terminal.js';


if (canUseTerminal) {
    const dir = await neko.makeTempDir('test-readline-hangup-XXXXXX');

    try {
        const result = path.join(dir, 'answers.json');
        const helper = path.join(import.meta.dirname, 'helpers', 'readline-hangup.js');
        const proc = new TerminalProcess([ 'run', helper, result ]);

        await proc.waitFor('first? ');
        await proc.type('one\r');
        await proc.waitFor('second? ');
        await proc.type('unfinished');
        await proc.waitFor('unfinished');
        await proc.hangUp();
        assert.eq(await proc.wait(), 0);

        const answers = JSON.parse(new TextDecoder().decode(await neko.readFile(result)));

        assert.deepEqual(answers, [ 'one', 'unfinished', null ]);
    } finally {
        await neko.remove(dir);
    }
}
