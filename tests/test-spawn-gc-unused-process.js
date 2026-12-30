// The program only waits for the child to exit. The pipes of its output were closed when the GC ran,
// so the child could not write any more (NJS-550).
import assert from 'neko:assert';

// As much as the streams keep, so they stop reading and nothing else holds them.
const code = `
    const stdout = neko.stdout.getWriter();
    const stderr = neko.stderr.getWriter();

    await stdout.write(new Uint8Array(64 * 1024));
    await stderr.write(new Uint8Array(64 * 1024));

    for (let i = 0; i < 30; i++) {
        await stdout.write(new TextEncoder().encode('out'));
        await stderr.write(new TextEncoder().encode('err'));
        await new Promise(resolve => setTimeout(resolve, 10));
    }
`;
const exited = neko.spawn([ neko.exePath, 'eval', code ], { stdout: 'pipe', stderr: 'pipe' }).wait();
const collect = setInterval(() => neko.engine.gc.run(), 5);

assert.eq((await exited).exit_status, 0);
clearInterval(collect);
