// A module from deserialize() can still be evaluated after the import of another module has failed, and
// again after its own imports have failed.

import assert from 'neko:assert';
import path from 'neko:path';

import { withFiles } from './helpers/with-files.js';


await withFiles({
    'a.js': 'import "./b.js"; import "./missing.js";',
    'b.js': 'import "./a.js";',
    'dep.js': 'ran.push("dep");',
}, async dir => {
    const encoder = new TextEncoder();

    const roundTrip = (code, name) => {
        const bytes = neko.engine.serialize(neko.engine.compile(encoder.encode(code), path.join(dir, name)));

        return neko.engine.deserialize(bytes);
    };

    const mapDep = file => neko.setImportMap({ imports: { dep: file } }, dir);

    globalThis.ran = [];
    mapDep('./dep.js');

    const first = roundTrip('ran.push("first");', 'first.js');
    const second = roundTrip('ran.push("second");', 'second.js');
    const user = roundTrip('import "dep"; ran.push("user");', 'user.js');

    for (const name of [ 'a.js', 'b.js' ]) {
        const error = await import(path.join(dir, name)).then(() => undefined, e => e);

        assert.ok(error instanceof ReferenceError, `${name}: ${error}`);
    }

    await neko.engine.evalBytecode(first);
    assert.deepEqual(globalThis.ran, [ 'first' ]);

    // The imports are looked up again when the module is evaluated.
    mapDep('./missing.js');
    assert.throws(() => neko.engine.evalBytecode(user), ReferenceError);

    await neko.engine.evalBytecode(second);
    assert.deepEqual(globalThis.ran, [ 'first', 'second' ]);

    mapDep('./dep.js');
    await neko.engine.evalBytecode(user);
    assert.deepEqual(globalThis.ran, [ 'first', 'second', 'dep', 'user' ]);
});
