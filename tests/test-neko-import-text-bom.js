// A text module may start with a byte order mark, which some editors on Windows write.
// Only one is dropped: any other U+FEFF belongs to the text. Bytes keep it.

import assert from 'neko:assert';
import path from 'neko:path';

import { createModuleServer } from './helpers/http-modules.js';

const text = { with: { type: 'text' } };
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-import-text-bom-XXXXXX'));
const server = await createModuleServer(target => target === '/bom.txt'
    ? '\ufeffhi'
    : `import text from './bom.txt' with { type: 'text' };
       export default escape(text);`);

try {
    for (const [ name, content, expected ] of [
        [ 'bom.txt', '\ufeffhi', 'hi' ],
        [ 'twice.txt', '\ufeff\ufeffhi', '\ufeffhi' ],
        [ 'inside.txt', 'h\ufeffi', 'h\ufeffi' ],
        [ 'alone.txt', '\ufeff', '' ],
        [ 'empty.txt', '', '' ],
    ]) {
        const file = path.join(dir, name);

        await neko.writeFile(file, content);

        assert.eq((await import(file, text)).default, expected, name);
    }

    const { default: bytes } = await import(path.join(dir, 'bom.txt'), { with: { type: 'bytes' } });

    assert.eq(bytes.join(), '239,187,191,104,105', 'bytes');

    const { result } = await server.import(`${server.url}main.js`);

    assert.eq(result, 'hi', 'over HTTP');
} finally {
    server.close();
    await neko.remove(dir, { recursive: true });
}
