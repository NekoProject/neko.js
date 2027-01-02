// The child exits and leaves a process in the background, which goes on writing to a stdout that nothing
// refers to. The GC closed its pipe once 64 KiB were unread, so that process ended (NJS-603).
import assert from 'neko:assert';

import { spawnBackground } from './helpers/background-process.js';

// Much more than the stream and the pipe hold, so the program has to read all of it.
const code = `
    const stdout = neko.stdout.getWriter();

    for (let i = 0; i < 64; i++) {
        await stdout.write(new Uint8Array(64 * 1024));
    }

    await neko.stderr.getWriter().write(new TextEncoder().encode('written'));
`;

if (navigator.userAgentData.platform !== 'Windows') {
    const output = spawnBackground(code, { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' }).stderr.text();
    const collect = setInterval(() => neko.engine.gc.run(), 5);

    assert.eq(await output, 'written');
    clearInterval(collect);
}
