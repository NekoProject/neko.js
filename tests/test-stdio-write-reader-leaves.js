// A chunk that does not fit into the pipe is still being written after write() has returned.
import assert from 'neko:assert';

const proc = neko.spawn([ neko.exePath, 'eval', `
    const writer = neko.stdout.getWriter();
    const error = await writer.write(new Uint8Array(4 * 1024 * 1024)).then(() => null, e => e);
    const same = await writer.closed.catch(e => e === error);

    console.error(JSON.stringify([ typeof error?.code, same ]));
` ], { stdout: 'pipe', stderr: 'pipe' });
const reader = proc.stdout.getReader();

await reader.read();
await reader.cancel();

const output = await proc.stderr.text();

assert.eq((await proc.wait()).exit_status, 0, output);
// Which error it is depends on the platform.
assert.deepEqual(JSON.parse(output), [ 'string', true ], 'write() and closed reject');
