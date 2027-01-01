// Usage: remove-small-directories.js <dir>
// Makes many small directories in <dir> and removes them all with one call of remove().

import assert from 'neko:assert';
import path from 'neko:path';

// More would mainly take longer, up to 13 s on macOS with 2000: after a while, every thread has
// allocated memory. With 1000, too few runs meet the bug on a fast disk.
const COUNT = 1500;
const BATCH = 100;

// remove() keeps the names of a directory in one buffer. With names of this length, the buffer grows
// twice within the same block of memory.
const names = [ 'file-01', 'file-02', 'file-03' ];

const tree = path.join(neko.args[3], 'tree');

async function makeSmallDirectory(dir) {
    await neko.makeDir(dir);
    await Promise.all(names.map(name => neko.writeFile(path.join(dir, name), '')));
}

await neko.makeDir(tree);

for (let i = 0; i < COUNT; i += BATCH) {
    await Promise.all(Array.from({ length: BATCH }, (_, j) => makeSmallDirectory(path.join(tree, `${i + j}`))));
}

await neko.remove(tree);

const error = await neko.stat(tree).catch(e => e);

assert.eq(error.code, 'ENOENT', 'nothing is left');
