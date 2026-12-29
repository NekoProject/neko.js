import assert from 'neko:assert';
import path from 'neko:path';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-remove-XXXXXX'));
const inner = path.join(dir, 'a', 'b');
const file = path.join(inner, 'file');

await neko.makeDir(inner, { recursive: true });
await neko.writeFile(file, 'data');
await neko.chmod(file, 0o444);

// Elsewhere, the entries of a read-only directory can't be deleted.
if (navigator.userAgentData.platform === 'Windows') {
    await neko.chmod(inner, 0o444);
    await neko.chmod(path.dirname(inner), 0o444);
}

await neko.remove(dir);
assert.eq(await neko.stat(dir).then(() => 'exists', e => e.code), 'ENOENT', 'read-only entries are deleted');
