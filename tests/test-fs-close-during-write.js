// Writes that were started before close() all reach the file, and no other file
// that got the same descriptor.
import assert from 'neko:assert';
import path from 'neko:path';

const ROUNDS = neko.env.TJS_GC_STRESS ? 10 : 200;
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-close-write-XXXXXX'));

try {
    const file = path.join(dir, 'data.txt');
    const otherFile = path.join(dir, 'other.txt');
    const chunk = new TextEncoder().encode('data');

    for (let i = 0; i < ROUNDS; i++) {
        const fh = await neko.open(file, 'w');
        const writes = [ 0, 4, 8, 12 ].map(offset => fh.write(chunk, offset));
        const closed = fh.close();
        const other = await neko.open(otherFile, 'w');

        for (const written of await Promise.all(writes)) {
            assert.eq(written, 4);
        }

        await closed;
        await other.close();

        assert.eq((await neko.stat(file)).size, 16, 'every write is in the file');
        assert.eq((await neko.stat(otherFile)).size, 0, 'none is in the other one');
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
