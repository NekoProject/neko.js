// write() was fulfilled as soon as the chunk was queued, so a program that exited after it
// lost what did not fit into the pipe.
import assert from 'neko:assert';

const size = 4 * 1024 * 1024;
const proc = neko.spawn([ neko.exePath, 'eval', `
    await neko.stdout.getWriter().write(new Uint8Array(${size}));
    neko.exit(0);
` ], { stdout: 'pipe' });

assert.eq((await proc.stdout.bytes()).byteLength, size, 'everything arrives');
assert.eq((await proc.wait()).exit_status, 0);
