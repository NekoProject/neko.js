// A typed array without a given length follows the size of a resizable buffer. Files are
// written from, and read into, the bytes that it has now: those that it had when it was
// created may be gone (NJS-201).

import assert from 'neko:assert';
import path from 'neko:path';

function resizedView(from, to) {
    const buffer = new ArrayBuffer(from, { maxByteLength: 1024 });
    const view = new Uint8Array(buffer);

    buffer.resize(to);

    return view;
}

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'test-fs-resized-viewXXXXXX'));

try {
    for (const [ from, to ] of [ [ 1024, 3 ], [ 3, 1024 ] ]) {
        const name = `${from} to ${to} bytes`;
        const file = await neko.open(path.join(dir, `${from}`), 'w+');

        try {
            assert.eq(await file.write(resizedView(from, to).fill(65), 0), to, `${name}: bytes written`);
            assert.eq((await file.stat()).size, to, `${name}: size of the file`);

            await file.write(new Uint8Array(2048).fill(66), 0);

            const view = resizedView(from, to);

            assert.eq(await file.read(view, 0), to, `${name}: bytes read`);
            assert.ok(view.every(byte => byte === 66), `${name}: every byte was read`);
        } finally {
            await file.close();
        }
    }
} finally {
    await neko.remove(dir);
}
