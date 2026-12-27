import assert from 'neko:assert';
import path from 'neko:path';

// The answer to a HEAD request has no body for URLs without a server either.

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-fetch-head-XXXXXX'));
const file = path.join(dir, 'file.txt');

await neko.writeFile(file, 'content');

try {
    for (const url of [ 'data:text/plain,content', `file://${file}` ]) {
        const response = await fetch(url, { method: 'HEAD' });

        assert.eq(response.status, 200, `${url}: status`);
        assert.eq(response.body, null, `${url}: body`);
        assert.eq(await response.text(), '', `${url}: text()`);
        assert.eq(await (await fetch(url)).text(), 'content', `${url}: GET`);
    }

    const missing = await fetch(`file://${file}.missing`, { method: 'HEAD' }).catch(e => e);

    assert.ok(missing instanceof TypeError, 'a file that is not there');
} finally {
    await neko.remove(dir, { recursive: true });
}
