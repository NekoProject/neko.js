// A module keeps its import attributes when it is serialized.

import assert from 'neko:assert';
import path from 'neko:path';

const { compile, serialize, deserialize, evalBytecode } = neko.engine;
const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-test-serialize-attributes-XXXXXX'));

try {
    const file = path.join(dir, 'data');

    await neko.writeFile(file, '{ "a": 1 }');

    const from = type => `from ${JSON.stringify(file)} with { type: '${type}' }`;
    const code = `
        import text ${from('text')};
        import bytes ${from('bytes')};
        import json ${from('json')};
        import { join } from 'neko:path';
        import * as namespace ${from('text')};
        export { default as again } ${from('json')};
        globalThis.imported = { text, bytes, json, join, namespace };
    `;
    const module = compile(new TextEncoder().encode(code), 'attributes.js');

    // The second time, the module to serialize comes from bytecode itself.
    for (const copy of [ deserialize(serialize(module)), deserialize(serialize(deserialize(serialize(module)))) ]) {
        delete globalThis.imported;
        await evalBytecode(copy);

        const { text, bytes, json, join, namespace } = globalThis.imported;

        assert.eq(text, '{ "a": 1 }', 'text');
        assert.ok(bytes instanceof Uint8Array, 'bytes are a Uint8Array');
        assert.eq(new TextDecoder().decode(bytes), text, 'bytes');
        assert.eq(json, { a: 1 }, 'json');
        assert.eq(join, path.join, 'an import without attributes');
        assert.eq(namespace.default, text, 'namespace');
    }
} finally {
    await neko.remove(dir, { recursive: true });
}
