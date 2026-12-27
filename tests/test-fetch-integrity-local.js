import assert from 'neko:assert';
import path from 'neko:path';

// The integrity option also works for data: and file: URLs.

const content = 'hello\n';
const right = `sha384-${new Uint8Array(await crypto.subtle.digest('SHA-384', new TextEncoder().encode(content))).toBase64()}`;
const wrong = 'sha384-wrong';
const dir = await neko.makeTempDir('test_XXXXXX');
const file = path.resolve(dir, 'a');

await neko.writeFile(file, content);

try {
    for (const url of [ `data:text/plain,${encodeURIComponent(content)}`, `file://${file}` ]) {
        const response = await fetch(url, { integrity: right });

        assert.eq(response.statusText, 'OK');
        assert.eq(await response.text(), content, url);
        assert.ok(await fetch(url, { integrity: wrong }).catch(e => e) instanceof TypeError, url);
    }
} finally {
    await neko.remove(dir);
}
