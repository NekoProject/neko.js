import assert from 'neko:assert';

const proc = neko.spawn([ neko.exePath, 'eval', '0' ], { stdin: 'pipe' });
const writer = proc.stdin.getWriter();

await proc.wait();

const error = await writer.write(Uint8Array.of(1)).then(() => null, e => e);

assert.equal(error?.code, 'EPIPE', 'writing to a child that has exited fails');
assert.equal(await writer.closed.catch(e => e), error, 'closed rejects with the same error');
