// Cancelling a file's stream during a read closes the file once, and only then:
// another file that is being opened stays open, at its beginning.
import assert from 'neko:assert';
import path from 'neko:path';

const ROUNDS = neko.env.TJS_GC_STRESS ? 10 : 200;
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-readable-cancel-XXXXXX'));

try {
    const file = path.join(dir, 'data.txt');

    await neko.writeFile(file, 'data');

    for (let i = 0; i < ROUNDS; i++) {
        const fh = await neko.open(file, 'r');
        const reader = fh.readable.getReader();
        const read = reader.read();

        // The stream starts reading a few microtasks after it was created.
        await Promise.resolve();
        await Promise.resolve();

        const cancelled = reader.cancel();
        const other = await neko.open(file, 'r');

        await cancelled;
        assert.ok((await read).done, 'cancelled');
        assert.eq(fh.fileno(), -1, 'closed');
        assert.eq(await other.read(new Uint8Array(8)), 4, 'the other file');
        await other.close();
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
