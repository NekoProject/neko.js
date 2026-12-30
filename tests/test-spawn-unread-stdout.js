// The program doesn't read the output of the child before it has exited. The stream kept only the first
// chunk of it, so the child had to wait after a few hundred short lines and never exited (NJS-550).
import assert from 'neko:assert';

// Every line takes a while if the GC runs before each allocation.
const lines = neko.env.TJS_GC_STRESS ? 100 : 1000;
const line = 'a line of the output\n';
const code = `
    const writer = neko.stdout.getWriter();
    const line = new TextEncoder().encode(${JSON.stringify(line)});

    for (let i = 0; i < ${lines}; i++) {
        await writer.write(line);
    }
`;
const proc = neko.spawn([ neko.exePath, 'eval', code ], { stdout: 'pipe' });

assert.eq((await proc.wait()).exit_status, 0);
assert.eq(await proc.stdout.text(), line.repeat(lines), 'nothing is lost');
