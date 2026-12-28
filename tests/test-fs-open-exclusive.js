// The flag x makes w and a fail if the file exists. Without one of them nothing
// would create the file, so that is an error, as in Node.js.
import assert from 'neko:assert';
import path from 'neko:path';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-open-exclusive-XXXXXX'));
const file = path.join(dir, 'data.txt');

async function openError(flags) {
    try {
        await using _ = await neko.open(file, flags);
    } catch (e) {
        return e;
    }

    assert.fail(`${flags} opened the file`);
}

async function assertMissing(flags) {
    const error = await neko.stat(file).catch(e => e);

    assert.eq(error.code, 'ENOENT', `${flags} does not create the file`);
}

try {
    for (const flags of [ 'x', 'rx', 'xr', 'x+', 'r+x' ]) {
        assert.ok(await openError(flags) instanceof TypeError, `${flags} without the file`);
        await assertMissing(flags);

        await neko.writeFile(file, 'old');
        assert.ok(await openError(flags) instanceof TypeError, `${flags} with the file`);
        await neko.remove(file);
    }

    for (const flags of [ 'wx', 'xw', 'wx+', 'ax', 'xa', 'ax+' ]) {
        const fh = await neko.open(file, flags);

        await fh.write(new TextEncoder().encode('new'));
        await fh.close();

        assert.eq((await openError(flags)).code, 'EEXIST', `${flags} with the file`);
        assert.eq(new TextDecoder().decode(await neko.readFile(file)), 'new', `${flags} leaves the file alone`);
        await neko.remove(file);
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
