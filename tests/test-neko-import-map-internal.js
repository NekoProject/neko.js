import assert from 'neko:assert';
import path from 'neko:path';


// An import map can't give user code the internal modules.
const helperDir = path.join(import.meta.dirname, 'helpers');

neko.setImportMap({
    imports: {
        'exact': 'tjs:internal/core',
        'prefix/': 'tjs:internal/',
        'my-path': 'tjs:path',
    },
    scopes: {
        './': { 'pkg': 'tjs:internal/core' },
    },
}, helperDir);

const imports = {
    'an exact target': 'exact',
    'a prefix target': 'prefix/core',
    'a target in a scope': path.join(helperDir, 'import-map-scoped-inner.js'),
};

for (const [ name, specifier ] of Object.entries(imports)) {
    let caught;

    try {
        await import(specifier);
    } catch (e) {
        caught = e;
    }

    assert.ok(caught instanceof ReferenceError, `${name} is rejected with a ReferenceError`);
    assert.ok(caught.message.includes('\'tjs:internal/core\''), `the error names the module: ${caught.message}`);
}

const { default: mapped } = await import('my-path');

assert.ok(mapped === path, 'other tjs: targets still work');
