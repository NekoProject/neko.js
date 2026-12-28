// Every absolute path and file: URL of a file loads the same module instance.

import assert from 'neko:assert';

const dir = import.meta.dirname;
const urlDir = new URL('.', `file:///${dir.replaceAll('\\', '/').replace(/^\//, '')}/`).href;
const a = await import('./helpers/file-url-mod.js');

for (const specifier of [
    `${dir}/helpers/file-url-mod.js`,
    `${dir}/helpers/../helpers/file-url-mod.js`,
    `${dir}/missing/../helpers/file-url-mod.js`,
    `${dir}/./helpers//file-url-mod.js`,
    `${urlDir}helpers/file-url-mod.js`,
    `${urlDir}helpers/../helpers/file-url-mod.js`,
    `${urlDir}missing/../helpers/file-url-mod.js`,
    `${urlDir}missing/%2E%2e/helpers/file-url-mod.js`,
    `${urlDir}./helpers//file-url-mod.js`,
]) {
    assert.ok(a === await import(specifier), `${specifier} loads the same module instance`);
}
