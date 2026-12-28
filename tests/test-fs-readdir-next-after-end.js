// next() keeps answering that the iteration is done once the directory ended,
// so another loop over the same handle ends at once.
import assert from 'neko:assert';
import path from 'neko:path';

const tmpDir = await neko.makeTempDir('test-fs-readdir-end-XXXXXX');

async function count(dir) {
    let entries = 0;

    for await (const _ of dir) {
        entries++;
    }

    return entries;
}

try {
    for (const files of [ 0, 3 ]) {
        for (let i = 0; i < files; i++) {
            await neko.writeFile(path.join(tmpDir, `f${i}`), 'x');
        }

        const dir = await neko.readDir(tmpDir);

        assert.eq(await count(dir), files, 'the first loop gets every entry');

        const next = dir.next();

        assert.ok(next instanceof Promise, 'next() still returns a promise');
        assert.eq((await next).done, true);
        assert.eq((await next).value, undefined);

        // Nothing is being read any more, so these don't have to take turns.
        const results = await Promise.all([ dir.next(), dir.next() ]);

        assert.ok(results.every(r => r.done));
        assert.eq(await count(dir), 0, 'another loop gets nothing');

        await dir.close();
        assert.throws(() => dir.next(), TypeError, 'closed');
    }
} finally {
    await neko.remove(tmpDir);
}
