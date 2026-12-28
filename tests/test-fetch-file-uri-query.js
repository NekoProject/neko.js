import assert from 'neko:assert';
import path from 'neko:path';

// The query and the fragment of a file: URL are not part of the file's name,
// but an escaped ? or # in its path is.

const windows = navigator.userAgentData.platform === 'Windows';
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-fetch-query-XXXXXX'));

async function check(name, escaped) {
    const file = path.join(dir, name);

    await neko.writeFile(file, name);

    for (const suffix of [ '', '?', '#', '?v=1', '#test', '?v=1#test', '#test?v=1', '?a/b', '#a/b', '?%zz', '#%zz' ]) {
        const url = `file://${path.join(dir, escaped)}${suffix}`;

        assert.eq(await (await fetch(url)).text(), name, url);
    }
}

try {
    await check('plain.txt', 'plain.txt');
    await check('a#b.txt', 'a%23b.txt');
    await check('a%3Fb.txt', 'a%253Fb.txt');

    // Windows has no file names with a question mark.
    if (!windows) {
        await check('a?b.txt', 'a%3Fb.txt');
        await check('a?b#c.txt', 'a%3fb%23c.txt');
    }

    const missing = await fetch(`file://${path.join(dir, 'missing.txt')}?v=1#test`).catch(e => e);

    assert.ok(missing instanceof TypeError, 'a file that is not there');
    assert.ok(missing.message.endsWith('missing.txt'), missing.message);
} finally {
    await neko.remove(dir, { recursive: true });
}
