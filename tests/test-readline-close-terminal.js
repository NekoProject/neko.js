import assert from 'neko:assert';
import path from 'neko:path';

import { TerminalProcess, canUseTerminal } from './helpers/terminal.js';


const helper = path.join(import.meta.dirname, 'helpers', 'readline-answer.js');

// Separate, so the interface has written the text before the program continues with console.log().
async function answer(proc, text) {
    await proc.type(text);
    await proc.waitFor(text);
    await proc.type('\r');
}

if (canUseTerminal) {
    const once = new TerminalProcess([ 'run', helper ]);

    await once.waitFor('question? ');
    await answer(once, 'one');
    assert.eq(await once.wait(), 0);
    assert.eq(once.output, 'question? one\nanswer: one\n');

    const again = new TerminalProcess([ 'run', helper, '--again' ]);

    await again.waitFor('question? ');
    await answer(again, 'one');
    await again.waitFor('again? ');
    await answer(again, 'two');
    assert.eq(await again.wait(), 0);
    assert.eq(again.output, 'question? one\nanswer: one\nagain? two\nnext answer: two\n');

    const pending = new TerminalProcess([ 'run', helper, '--close-pending' ]);

    await pending.waitFor('question? ');
    await answer(pending, 'one');
    assert.eq(await pending.wait(), 0);
    assert.eq(pending.output, 'question? one\nanswer: one\npending? closed: null\n');
}
