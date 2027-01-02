// The program reads the output of a process in the background only after the child has exited and the GC
// has run. As long as it refers to the stream, nothing of it is discarded.
import assert from 'neko:assert';

import { spawnBackground } from './helpers/background-process.js';

const size = 1024 * 1024;

if (navigator.userAgentData.platform !== 'Windows') {
    const proc = spawnBackground(`await neko.stdout.getWriter().write(new Uint8Array(${size}))`, {
        stdin: 'ignore', stdout: 'pipe'
    });

    await proc.wait();

    for (let i = 0; i < 20; i++) {
        neko.engine.gc.run();
        await new Promise(resolve => setTimeout(resolve, 10));
    }

    assert.eq((await proc.stdout.bytes()).byteLength, size);
}
