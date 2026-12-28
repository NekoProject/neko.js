import assert from 'tjs:assert';

const a = await import('./helpers/file-url-mod.js');

for (const specifier of [
    '../tests/helpers/file-url-mod.js',
    './helpers/../helpers/file-url-mod.js',
    './helpers/import-map-prefix/../file-url-mod.js',
    './missing/../helpers/file-url-mod.js',
    './missing/also-missing/../../helpers/file-url-mod.js',
    './helpers/../../tests/helpers/file-url-mod.js',
    './helpers/./file-url-mod.js',
    './/helpers//file-url-mod.js',
]) {
    assert.ok(a === await import(specifier), `${specifier} loads the same module instance`);
}
