// Reading the body of a file: URL fails with signal.reason once the signal
// aborts. A signal that doesn't changes nothing about the body.
import assert from 'neko:assert';
import path from 'neko:path';

const SIZE = 256 * 1024;
const reason = new Error('mine');
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-fetch-file-abort-XXXXXX'));
const file = path.join(dir, 'data.bin');

await neko.writeFile(file, new Uint8Array(SIZE).fill(7));

async function start() {
    const ac = new AbortController();
    const response = await fetch(`file://${file}`, { signal: ac.signal });

    return { ac, response };
}

async function rejection(promise, label) {
    try {
        await promise;
    } catch (e) {
        return e;
    }

    assert.fail(`${label}: should reject`);
}

try {
    // Before the first read.
    {
        const { ac, response } = await start();

        ac.abort(reason);
        assert.is(await rejection(response.text(), 'unread'), reason, 'unread');
    }

    // Between two reads.
    {
        const { ac, response } = await start();
        const reader = response.body.getReader();
        const { value } = await reader.read();

        assert.ok(value.length < SIZE, 'the first read is not the whole file');
        ac.abort(reason);
        assert.is(await rejection(reader.read(), 'between reads'), reason, 'between reads');
    }

    // During a read.
    {
        const { ac, response } = await start();
        const read = response.body.getReader().read();

        ac.abort(reason);
        assert.is(await rejection(read, 'during a read'), reason, 'during a read');
    }

    // Not aborted: read to the end, with either kind of reader.
    {
        const { response } = await start();
        const bytes = new Uint8Array(await response.arrayBuffer());

        assert.eq(bytes.length, SIZE, 'whole file');
        assert.ok(bytes.every(b => b === 7), 'content');
    }

    {
        const { response } = await start();
        const reader = response.body.getReader({ mode: 'byob' });
        let size = 0;

        while (true) {
            const { value, done } = await reader.read(new Uint8Array(50000));

            if (done) {
                break;
            }

            size += value.length;
        }

        assert.eq(size, SIZE, 'whole file, BYOB reader');
    }

    // Not aborted: cancelled during a read.
    {
        const { response } = await start();
        const reader = response.body.getReader();
        const read = reader.read();

        await reader.cancel();
        assert.ok((await read).done, 'cancelled');
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
