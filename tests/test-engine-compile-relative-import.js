// The relative imports of compiled code resolve against the directory in its
// name, which can have forward slashes on every platform and can be the root.

import assert from 'neko:assert';
import path from 'neko:path';

const cases = [
    [ 'main.js', './missing.js', 'missing.js' ],
    [ 'dir/main.js', './missing.js', 'dir/missing.js' ],
    [ 'dir/main.js', '../missing.js', 'missing.js' ],
    [ '/main.js', './missing.js', '/missing.js' ],
    [ '/dir/main.js', '../missing.js', '/missing.js' ],
];

for (const [ name, specifier, resolved ] of cases) {
    let caught;

    try {
        neko.engine.compile(new TextEncoder().encode(`import '${specifier}';`), name);
    } catch (e) {
        caught = e;
    }

    assert.eq(caught?.message, `could not load '${path.normalize(resolved)}'`, `${specifier} in ${name}`);
}
