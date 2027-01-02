// Ends while a process that its child left in the background still runs and holds the pipe of an output
// that nothing refers to. That process waits for the end of the stdin that it shares with this one.
import assert from 'neko:assert';

import { spawnBackground } from './background-process.js';

// Much more than the stream and the pipe hold, so it is only written once the GC has collected the
// stream and the program reads the rest.
const code = `
    await neko.stdout.getWriter().write(new Uint8Array(4 * 1024 * 1024));
    await neko.stderr.getWriter().write(new TextEncoder().encode('written'));
    await neko.stdin.getReader().read();
`;
const stderr = spawnBackground(code, { stdin: 'inherit', stdout: 'pipe', stderr: 'pipe' }).stderr.getReader();
const collect = setInterval(() => neko.engine.gc.run(), 5);
const { value } = await stderr.read();

assert.eq(new TextDecoder().decode(value), 'written');
clearInterval(collect);

// Reading it would keep the program running.
await stderr.cancel();
