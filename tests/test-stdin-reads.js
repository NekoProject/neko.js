import assert from 'neko:assert';
import path from 'neko:path';


const encoder = new TextEncoder();
const decoder = new TextDecoder();

// The pipe stays open until the process has ended.
async function run(mode, inputs) {
    const helper = path.join(import.meta.dirname, 'helpers', 'stdin-reads.js');
    const proc = neko.spawn([ neko.exePath, 'run', helper, mode ], { stdin: 'pipe', stdout: 'pipe' });
    const writer = proc.stdin.getWriter();
    let stdout = '';

    if (inputs[0][0] === '') {
        await writer.write(encoder.encode(inputs.shift()[1]));
    }

    for await (const chunk of proc.stdout) {
        stdout += decoder.decode(chunk, { stream: true });

        if (inputs.length && stdout.endsWith(inputs[0][0])) {
            await writer.write(encoder.encode(inputs.shift()[1]));
        }
    }

    assert.eq((await proc.wait()).exit_status, 0);

    return stdout;
}

assert.eq(await run('concurrent', [ [ '', 'one' ], [ 'first: one\n', 'two' ] ]), 'first: one\nsecond: two\n');
assert.eq(await run('release', [ [ 'waiting\n', 'one' ] ]), 'TypeError\nwaiting\nfirst: one\n');
assert.eq(await run('cancel', [ [ 'waiting\n', 'one' ] ]), 'waiting\nfirst: one\n');
assert.eq(
    await run('cancelReader', [ [ 'locked: false\n', 'one' ] ]),
    'locked: true\nlocked: false\nfirst: one\n'
);
