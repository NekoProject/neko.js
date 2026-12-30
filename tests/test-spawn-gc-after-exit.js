// The pipes of a child stay open while it runs, also those that nothing refers to. Once it has exited,
// the GC closes them, but not before the program has read the output that it still refers to.
import assert from 'neko:assert';

import { openFds } from './helpers/open-fds.js';

const options = { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' };
const args = [ neko.exePath, 'eval', 'console.log("output")' ];

// The first pass can leave what the last child used.
async function collect() {
    for (let i = 0; i < 3; i++) {
        neko.engine.gc.run();
        await new Promise(resolve => setTimeout(resolve, 10));
    }
}

async function run() {
    const proc = neko.spawn(args, options);
    const { stdout } = proc;

    await proc.wait();

    return stdout;
}

const stdout = await run();

await collect();
assert.eq((await stdout.text()).trim(), 'output');
await collect();

const fds = await openFds();

for (let i = 0; i < 5; i++) {
    await run();
}

await collect();
assert.eq(await openFds(), fds, 'no pipe is left open');
