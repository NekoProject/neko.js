// close() called again while the first one is still running leaves alone a file
// that got the same descriptor in the meantime.
import assert from 'neko:assert';
import path from 'neko:path';

const ROUNDS = neko.env.TJS_GC_STRESS ? 10 : 200;
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-close-twice-XXXXXX'));

try {
    const file = path.join(dir, 'data.txt');

    await neko.writeFile(file, 'data');

    for (let i = 0; i < ROUNDS; i++) {
        const fh = await neko.open(file, 'r');
        const first = fh.close();

        assert.eq(fh.fileno(), -1, 'the descriptor is gone as soon as close() is called');

        const opening = neko.open(file, 'r');

        await Promise.all([ first, fh.close(), fh[Symbol.asyncDispose]() ]);

        const other = await opening;

        assert.eq(await other.read(new Uint8Array(4)), 4, 'the other file is still open');
        await other.close();
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
