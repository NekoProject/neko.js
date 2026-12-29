// C reads a path up to the first null byte, but the program has checked all of it, for example
// its extension. As in Node.js, such a path is refused. The promise is rejected, so that a path
// that comes from a client can't throw where only a rejection is handled.
import assert from 'neko:assert';
import path from 'neko:path';

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-path-nul-XXXXXX'));
const file = path.join(dir, 'secret.key');
const subdir = path.join(dir, 'subdir');
const other = path.join(dir, 'other');
const now = new Date();

const calls = {
    'readFile': () => neko.readFile(`${file}\0.json`),
    'writeFile': () => neko.writeFile(`${other}\0.png`, 'new'),
    'writeFile over a file': () => neko.writeFile(`${file}\0.png`, 'new'),
    'open': () => neko.open(`${file}\0.png`, 'r'),
    'stat': () => neko.stat(`${file}\0.png`),
    'lstat': () => neko.lstat(`${file}\0.png`),
    'realPath': () => neko.realPath(`${file}\0.png`),
    'statFs': () => neko.statFs(`${dir}\0.png`),
    'readDir': () => neko.readDir(`${dir}\0.png`),
    'readLink': () => neko.readLink(`${path.join(dir, 'link')}\0.png`),
    'remove': () => neko.remove(`${file}\0.png`),
    'remove with retries': () => neko.remove(`${file}\0.png`, { maxRetries: 2 }),
    'remove a directory': () => neko.remove(`${subdir}\0.png`),
    'rename from': () => neko.rename(`${file}\0.png`, other),
    'rename to': () => neko.rename(file, `${other}\0.png`),
    'copyFile from': () => neko.copyFile(`${file}\0.png`, other),
    'copyFile to': () => neko.copyFile(file, `${other}\0.png`),
    'link from': () => neko.link(`${file}\0.png`, other),
    'link to': () => neko.link(file, `${other}\0.png`),
    'symlink from': () => neko.symlink(`${file}\0.png`, other),
    'symlink to': () => neko.symlink(file, `${other}\0.png`),
    'makeDir': () => neko.makeDir(`${other}\0.png`),
    'makeDir, recursive': () => neko.makeDir(`${other}\0.png`, { recursive: true }),
    'makeTempDir': () => neko.makeTempDir(`${other}XXXXXX\0.png`),
    'makeTempFile': () => neko.makeTempFile(`${other}XXXXXX\0.png`),
    'chmod': () => neko.chmod(`${file}\0.png`, 0o777),
    'chown': () => neko.chown(`${file}\0.png`, 0, 0),
    'lchown': () => neko.lchown(`${file}\0.png`, 0, 0),
    'utime': () => neko.utime(`${file}\0.png`, now, now),
    'lutime': () => neko.lutime(`${file}\0.png`, now, now),
    'null byte at the start': () => neko.readFile('\0'),
    'null byte at the end': () => neko.readFile(`${file}\0`),
    'null byte after a character outside ASCII': () => neko.stat(`${dir}/é\0`),
};

try {
    await neko.writeFile(file, 'old');
    await neko.makeDir(subdir);

    if (neko.system.platform !== 'windows') {
        await neko.symlink(file, path.join(dir, 'link'));
    }

    const names = await list();

    for (const [ name, call ] of Object.entries(calls)) {
        // Not inside of an async function, which would turn an exception into a rejection.
        const error = await call().then(() => null, e => e);

        assert.ok(error instanceof TypeError, `${name}: ${error}`);
        assert.ok(error.message.includes('null byte'), `${name}: ${error}`);
    }

    assert.eq(await list(), names, 'no file was created, renamed or removed');
    assert.eq(new TextDecoder().decode(await neko.readFile(file)), 'old', 'the file was not written');
} finally {
    await neko.remove(dir, { recursive: true });
}

async function list() {
    const names = [];

    for await (const { name } of await neko.readDir(dir)) {
        names.push(name);
    }

    return names.sort();
}
