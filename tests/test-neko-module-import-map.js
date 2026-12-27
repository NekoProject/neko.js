import assert from 'neko:assert';
import path from 'neko:path';


const helperDir = path.join(import.meta.dirname, 'helpers');

neko.setImportMap({
    imports: {
        'my-path': 'neko:path',
        'my-internal': 'neko:internal/core',
        'neko:uuid': './import-map-lib.js',
    }
}, helperDir);

const { default: mapped } = await import('my-path');

assert.ok(mapped === path, 'a neko: target resolves to the builtin module');

let caught;

try {
    await import('my-internal');
} catch (e) {
    caught = e;
}

assert.ok(caught instanceof ReferenceError, 'a neko: target cannot reach internal modules');

const remapped = await import('neko:uuid');

assert.eq(remapped.value, 'from-import-map', 'a neko: key is matched as written');

const builtin = await import('tjs:uuid');

assert.eq(builtin.value, undefined, 'a neko: key does not affect the tjs: name');
assert.eq(typeof builtin.default.v4, 'function', 'tjs:uuid is still the builtin module');
