// A module only gets WASI if the import object has it, and under the name that the module
// imports. It used to get the stdin and stdout of the program without that (NJS-314).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const { Instance, instantiate, LinkError, Module } = WebAssembly;

// (module (import NAME "sched_yield" (func $yield (result i32)))
//         (memory (export "memory") 1)
//         (func (export "run") (result i32) (call $yield)))
const newModule = name => new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 16 + name.length, 1, name.length, ...new TextEncoder().encode(name),
    11, 115, 99, 104, 101, 100, 95, 121, 105, 101, 108, 100, 0, 0,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    7, 16, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 3, 114, 117, 110, 0, 1,
    10, 6, 1, 4, 0, 16, 0, 11,
]));
const names = [ 'wasi_unstable', 'wasi_snapshot_preview1' ];

for (const name of [ ...names, 'wasi_ephemeral_nn' ]) {
    const module = newModule(name);

    assert.throws(() => new Instance(module), TypeError, `${name}: no import object`);

    for (const ns of [ undefined, null ]) {
        assert.throws(() => new Instance(module, { [name]: ns }), TypeError, `${name}: no namespace`);
    }

    for (const ns of [ {}, { sched_yield: null }, { sched_yield: 1 } ]) {
        assert.throws(() => new Instance(module, { [name]: ns }), LinkError, `${name}: nothing to call`);
    }

    const error = await instantiate(module, {}).then(() => null, e => e);

    assert.ok(error instanceof TypeError, `${name}: instantiate() fails, too`);
    assert.ok(error.message.includes(`#${name}#sched_yield`), error.message);
}

for (const version of names) {
    const wasi = new WASI({ version });

    for (const name of names) {
        const module = newModule(name);

        // The key in the import object counts, and not the version of the WASI object.
        assert.eq(new Instance(module, { [name]: wasi.wasiImport }).exports.run(), 0);

        if (name !== version) {
            assert.throws(() => new Instance(module, wasi.getImportObject()), TypeError, `${version} is not ${name}`);
        }
    }
}
