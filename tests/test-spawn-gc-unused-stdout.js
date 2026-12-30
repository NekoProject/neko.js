// Nothing refers to the stdout of the child here. Its pipe was closed when the GC ran, so the next
// output ended the child, and writing to its stdin failed with EPIPE (NJS-550).
import assert from 'neko:assert';

// The child answers each line on stdout, which nobody reads, and confirms on stderr that it could.
// The first answer is as much as the stream keeps, so it stops reading and nothing else holds it.
const code = `
    const stdout = neko.stdout.getWriter();
    const stderr = neko.stderr.getWriter();

    await stdout.write(new Uint8Array(64 * 1024));

    for await (const line of neko.stdin) {
        await stdout.write(line);
        await stderr.write(new TextEncoder().encode('.'));
    }
`;

function start() {
    const proc = neko.spawn([ neko.exePath, 'eval', code ], { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });

    return [ proc.stdin.getWriter(), proc.stderr.getReader(), proc.wait() ];
}

const [ writer, confirmations, exited ] = start();

for (let i = 0; i < 5; i++) {
    await writer.write(new TextEncoder().encode('line\n'));

    const { value } = await confirmations.read();

    assert.eq(value && new TextDecoder().decode(value), '.', `the child could write line ${i}`);

    await new Promise(resolve => setTimeout(resolve, 10));
    neko.engine.gc.run();
}

await writer.close();
assert.eq((await exited).exit_status, 0, 'the child ended by itself');
