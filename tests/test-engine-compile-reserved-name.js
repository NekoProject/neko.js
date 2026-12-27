// A module whose name starts with 'tjs:' may import the internal modules, so
// compile() doesn't give such a name to user code.

import assert from 'neko:assert';

const code = new TextEncoder().encode('import core from \'tjs:internal/core\'; globalThis.leak = core;');

for (const name of [ 'tjs:mine', 'tjs:path', 'tjs:internal/core' ]) {
    let caught;

    try {
        await neko.engine.evalBytecode(neko.engine.compile(code, name));
    } catch (e) {
        caught = e;
    }

    assert.ok(caught instanceof TypeError, `${name} is refused with a TypeError (${caught})`);
    assert.ok(caught.message.includes(`'${name}'`), `the error names ${name}: ${caught.message}`);
}

assert.eq(globalThis.leak, undefined, 'the code did not run');
