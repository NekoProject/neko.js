// A path that can only be a directory doesn't load the file of that name.

import assert from 'neko:assert';

for (const end of [ '/', '/.', '/x/..', '//' ]) {
    const specifier = `./helpers/file-url-mod.js${end}`;
    let caught;

    try {
        await import(specifier);
    } catch (e) {
        caught = e;
    }

    assert.ok(caught instanceof ReferenceError, `${specifier} is not found (${caught})`);
}
