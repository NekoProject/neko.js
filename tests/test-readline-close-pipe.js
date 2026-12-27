import assert from 'neko:assert';
import path from 'neko:path';


const args = [ neko.exePath, 'run', path.join(import.meta.dirname, 'helpers', 'readline-answer.js') ];
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// The pipe stays open until the process has ended.
async function run(option, inputs) {
    const proc = neko.spawn([ ...args, option ], { stdin: 'pipe', stdout: 'pipe' });
    const writer = proc.stdin.getWriter();
    let stdout = '';

    for await (const chunk of proc.stdout) {
        stdout += decoder.decode(chunk, { stream: true });

        if (inputs.length && stdout.endsWith(inputs[0][0])) {
            await writer.write(encoder.encode(inputs.shift()[1]));
        }
    }

    const { exit_status } = await proc.wait();

    assert.eq(exit_status, 0);

    return stdout;
}

const first = [ 'question? ', 'one\n' ];

assert.eq(await run('--once', [ first ]), 'question? answer: one\n');

// What is written after close() is there for the next reader.
assert.eq(await run('--again', [ first, [ 'again? ', 'two\n' ] ]),
    'question? answer: one\nagain? next answer: two\n');

assert.eq(await run('--close-pending', [ first ]), 'question? answer: one\npending? closed: null\n');
