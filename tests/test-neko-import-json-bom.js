// A JSON module may start with a byte order mark, which some editors on Windows write.
// Only one is dropped: any other U+FEFF belongs to the JSON.

import assert from 'neko:assert';
import path from 'neko:path';

import { createModuleServer } from './helpers/http-modules.js';

const json = { with: { type: 'json' } };
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-import-json-bom-XXXXXX'));
const server = await createModuleServer(() => '\ufeff"json"');

async function write(name, text) {
    const file = path.join(dir, name);

    await neko.writeFile(file, text);

    return file;
}

try {
    const file = await write('bom.json', '\ufeff{"x":42}');

    assert.eq((await import(file, json)).default.x, 42, 'with a type attribute');
    assert.eq((await import(file)).default.x, 42, 'without a type attribute');

    const inside = await write('inside.json', '"\ufeffa"');

    assert.eq((await import(inside, json)).default, '\ufeffa', 'inside a string');

    for (const [ name, text ] of [
        [ 'twice.json', '\ufeff\ufeff{"x":42}' ],
        [ 'after-space.json', ' \ufeff{"x":42}' ],
        [ 'alone.json', '\ufeff' ],
    ]) {
        const invalid = await write(name, text);

        const error = await import(invalid, json).then(() => undefined, e => e);

        assert.ok(error instanceof SyntaxError, name);
    }

    const { result } = await server.import(`${server.url}bom.json`);

    assert.eq(result, 'json', 'over HTTP');
} finally {
    server.close();
    await neko.remove(dir);
}
