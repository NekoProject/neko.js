// As in Node.js, no directory is made if there is a null byte anywhere in the path.
import assert from 'neko:assert';
import path from 'neko:path';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-make-dir-nul-XXXXXX'));

try {
    for (const name of [ 'new/x\0/y', 'new/x/y\0', 'new\0/x/y' ]) {
        const error = await neko.makeDir(path.join(dir, name), { recursive: true }).then(() => null, e => e);

        assert.ok(error instanceof TypeError, `${JSON.stringify(name)}: ${error}`);
        assert.ok(error.message.includes('null byte'), error.message);
        assert.eq(await list(), [], JSON.stringify(name));
    }
} finally {
    await neko.remove(dir, { recursive: true });
}

async function list() {
    const names = [];

    for await (const entry of await neko.readDir(dir)) {
        names.push(entry.name);
    }

    return names;
}
