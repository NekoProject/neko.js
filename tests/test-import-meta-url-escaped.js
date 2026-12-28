import assert from 'neko:assert';
import path from 'neko:path';

// Directory names, and how they look in a URL.
const names = {
    'a#b': 'a%23b',
    'a%20b': 'a%2520b',
    'with space': 'with%20space',
    'é中😀': '%C3%A9%E4%B8%AD%F0%9F%98%80',
    '[a]^{b}`~': '%5Ba%5D%5E%7Bb%7D%60%7E',
    'a!$&\'()+,;=@b': 'a!$&\'()+,;=@b',
};

if (navigator.userAgentData.platform !== 'Windows') {
    Object.assign(names, {
        'a?b': 'a%3Fb',
        'a\\b': 'a%5Cb',
        'a\nb': 'a%0Ab',
        '<a>|"b*:': '%3Ca%3E%7C%22b*:',
    });
}

const tmpDir = await neko.realPath(await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-import-meta-url-XXXXXX')));

try {
    // Where the URL led when it wasn't escaped.
    await neko.makeDir(path.join(tmpDir, 'a b'));
    await neko.writeFile(path.join(tmpDir, 'b.js'), 'export default "wrong";');
    await neko.writeFile(path.join(tmpDir, 'a b', 'b.js'), 'export default "wrong";');

    for (const [ name, escaped ] of Object.entries(names)) {
        const dir = path.join(tmpDir, name);
        const file = path.join(dir, 'main.js');

        await neko.makeDir(dir);
        await neko.writeFile(path.join(dir, 'b.js'), `export default ${JSON.stringify(name)};`);
        await neko.writeFile(file, `
            export const meta = { ...import.meta };
            export const viaUrl = await import(new URL('./b.js', import.meta.url));
            export const viaPath = await import('./b.js');
        `);

        const { meta, viaUrl, viaPath } = await import(file);

        assert.ok(meta.url.endsWith(`/${escaped}/main.js`), `the name is escaped: ${meta.url}`);
        assert.eq(new URL(meta.url).href, meta.url, 'parsing the URL does not change it');
        assert.eq(viaUrl.default, name, 'the URL leads to the file next to the module');
        assert.ok(viaUrl === viaPath, 'the URL and the relative path load the same instance');
        assert.eq(meta.path, file, 'import.meta.path is a native path');
        assert.eq(meta.dirname, dir, 'import.meta.dirname is a native path');
        assert.eq(meta.basename, 'main.js', 'import.meta.basename is a file name');
    }
} finally {
    await neko.remove(tmpDir, { recursive: true });
}
