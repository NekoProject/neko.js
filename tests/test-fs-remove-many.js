// remove() gives its thread back all the time, and has to go on where it was. Some systems also skip
// entries of a large directory when others are removed while it is being read.
import assert from 'neko:assert';
import path from 'neko:path';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-remove-XXXXXX'));
const names = Array.from({ length: 5000 }, (_, i) => `file-with-a-longer-name-${i}`);

await neko.makeDir(path.join(dir, 'a', 'b'), { recursive: true });

for (const parent of [ dir, path.join(dir, 'a', 'b') ]) {
    await Promise.all(names.map(name => neko.writeFile(path.join(parent, name), '')));
}

await neko.remove(dir);
assert.eq(await neko.stat(dir).catch(e => e.code), 'ENOENT', 'nothing is left');
