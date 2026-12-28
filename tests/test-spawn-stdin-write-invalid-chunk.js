import assert from 'neko:assert';
import path from 'neko:path';

const catScript = path.join(import.meta.dirname, 'helpers', 'stdin-cat.js');
const proc = neko.spawn([ neko.exePath, 'run', catScript ], { stdin: 'pipe', stdout: 'ignore' });
const writer = proc.stdin.getWriter();
const error = await writer.write(42).then(() => null, e => e);

assert.ok(error instanceof TypeError, 'writing a number fails');
assert.equal(await writer.closed.catch(e => e), error, 'closed rejects with the same error');

proc.kill('SIGKILL');
await proc.wait();
