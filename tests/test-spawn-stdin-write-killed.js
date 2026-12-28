import assert from 'neko:assert';

// The child never reads, so a chunk larger than the pipe is still being written when it dies.
const proc = neko.spawn([ neko.exePath, 'eval', 'setInterval(() => {}, 1000)' ], { stdin: 'pipe' });
const writer = proc.stdin.getWriter();
const write = writer.write(new Uint8Array(4 * 1024 * 1024));

proc.kill('SIGKILL');

const error = await write.then(() => null, e => e);

// Which error it is depends on the platform.
assert.ok(error?.code, 'the interrupted write fails');
assert.equal(await writer.closed.catch(e => e), error, 'closed rejects with the same error');

await proc.wait();
