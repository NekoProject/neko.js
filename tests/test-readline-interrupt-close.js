import assert from 'neko:assert';
import path from 'neko:path';

import { createTestInterface, watchReads } from './helpers/readline-input.js';
import { TerminalProcess, canUseTerminal } from './helpers/terminal.js';


const stopWatching = watchReads();

function settle(promise) {
    return promise.then(value => ({ value }), error => ({ error }));
}

async function assertAborted(promise) {
    const { error } = await settle(promise);

    assert.ok(error instanceof DOMException);
    assert.eq(error.name, 'AbortError');
}

// Ctrl-C closes the interface, as in Node.js.
const question = createTestInterface({ terminal: true });
const answer = question.rl.question('? ');

question.type('text\x03ignored\r');
await assertAborted(answer);
await assertAborted(question.rl.question('? '));
assert.eq(await question.rl.readline(), null);
assert.eq(question.input.locked, false);

// While the program does something else, it also drops the lines that were typed ahead.
const busy = createTestInterface({ terminal: true });

busy.type('one\r\x03');
await new Promise(resolve => setTimeout(resolve, 10));
await assertAborted(busy.rl.question('? '));

// readline() and the iteration just end.
const lines = createTestInterface({ terminal: true });
const line = lines.rl.readline();

lines.type('\x03');
assert.eq(await line, null);

for await (const unexpected of lines.rl) {
    assert.fail(`unexpected line ${unexpected}`);
}

// close() doesn't abort a question.
const closed = createTestInterface({ terminal: true });
const unanswered = closed.rl.question('? ');

closed.rl.close();
assert.eq(await unanswered, null);
assert.eq(await closed.rl.question('? '), null);

stopWatching();

if (canUseTerminal) {
    const helper = path.join(import.meta.dirname, 'helpers', 'readline-interrupt.js');
    const asking = new TerminalProcess([ 'run', helper ]);

    await asking.waitFor('question? ');
    await asking.type('text');
    await asking.waitFor('text');
    await asking.type('\x03');
    await asking.waitFor('\n');
    assert.eq(await asking.wait(), 1);

    const iterating = new TerminalProcess([ 'run', helper, '--iterate' ]);

    await iterating.waitFor('> ');
    await iterating.type('one\r');
    await iterating.waitFor('line: one\n');
    await iterating.type('\x03');
    await iterating.waitFor('end\n');
    assert.eq(await iterating.wait(), 0);
}
