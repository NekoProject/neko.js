// close() waits for the operations in flight, like Node's FileHandle: a read that
// ran after it could hit another file that got the same descriptor.
import assert from 'neko:assert';
import path from 'neko:path';

// Reading an empty FIFO is what keeps a read in flight for as long as we want.
if (navigator.userAgentData.platform !== 'Windows') {
    const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-close-read-XXXXXX'));

    try {
        const fifo = path.join(dir, 'fifo');

        assert.eq((await neko.spawn([ 'mkfifo', fifo ]).wait()).exit_status, 0, 'mkfifo');

        const fh = await neko.open(fifo, 'r+');
        const buf = new Uint8Array(8);
        const order = [];
        const read = fh.read(buf).finally(() => order.push('read'));
        const closing = fh.close();
        const closed = closing.finally(() => order.push('close'));

        assert.is(fh.close(), closing, 'close() again while the first one waits');

        // The file is still usable until the read ends.
        assert.ok((await fh.stat()).isFIFO, 'stat() while close() waits');
        assert.eq(order.length, 0, 'neither has ended');

        await fh.write(new TextEncoder().encode('data'));

        assert.eq(await read, 4, 'the read gets its data');
        await closed;
        assert.eq(order.join(), 'read,close');
        assert.eq(fh.fileno(), -1, 'closed');
        await fh.close();
    } finally {
        await neko.remove(dir, { recursive: true });
    }
}
