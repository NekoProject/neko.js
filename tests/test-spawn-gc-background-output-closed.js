// The program reads the output of a process in the background that nothing refers to, and discards it.
// When that process ends, so does the output, and no pipe is left open.
import assert from 'neko:assert';

import { spawnBackground } from './helpers/background-process.js';
import { openFds } from './helpers/open-fds.js';

async function collect() {
    for (let i = 0; i < 3; i++) {
        neko.engine.gc.run();
        await new Promise(resolve => setTimeout(resolve, 10));
    }
}

async function run() {
    const code = 'await neko.stdout.getWriter().write(new Uint8Array(1024 * 1024))';
    const ended = spawnBackground(code, { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' }).stderr.text();
    const timer = setInterval(() => neko.engine.gc.run(), 5);

    assert.eq(await ended, '');
    clearInterval(timer);
}

if (navigator.userAgentData.platform !== 'Windows') {
    // The first one can leave something open that the next ones use again.
    await run();
    await collect();

    const fds = await openFds();

    for (let i = 0; i < 5; i++) {
        await run();
    }

    await collect();
    assert.eq(await openFds(), fds);
}
