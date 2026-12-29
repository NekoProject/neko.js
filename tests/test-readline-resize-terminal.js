import assert from 'neko:assert';
import path from 'neko:path';

import { TerminalProcess, canUseTerminal } from './helpers/terminal.js';


if (canUseTerminal) {
    const proc = new TerminalProcess([ 'run', path.join(import.meta.dirname, 'helpers', 'readline-answer.js') ]);

    await proc.waitFor('question? ');
    await proc.type('one');
    await proc.waitFor('one');

    // The line is drawn again without a key.
    await proc.resize(40);
    await proc.waitFor('question? one');
    await proc.resize(100);
    await proc.waitFor('question? one');

    await proc.type('\r');
    assert.eq(await proc.wait(), 0);
    assert.ok(proc.output.endsWith('question? one\nanswer: one\n'), proc.output);
}
