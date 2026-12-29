// An instance is not created if its module imports a function that WASI does not have. This
// used to be an error only when the module called it (NJS-431).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const { Instance, instantiate, LinkError, Module } = WebAssembly;

// (module (import NS NAME (func $f (result i32)))
//         (memory (export "memory") 1)
//         (func (export "run") (result i32) (call $f)))
const newModule = (ns, name) => new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 5 + ns.length + name.length, 1, ...[ ns, name ].flatMap(s => [ s.length, ...new TextEncoder().encode(s) ]), 0, 0,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    7, 16, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 3, 114, 117, 110, 0, 1,
    10, 6, 1, 4, 0, 16, 0, 11,
]));

for (const version of [ 'wasi_unstable', 'wasi_snapshot_preview1' ]) {
    const wasi = new WASI({ version });

    // WAMR finds a function with an underscore before its name, too.
    for (const name of [ 'no_such', '_sched_yield' ]) {
        const module = newModule(version, name);

        for (const imports of [ wasi.getImportObject(), { [version]: { ...wasi.wasiImport } } ]) {
            assert.throws(() => new Instance(module, imports), LinkError, name);
        }

        const error = await instantiate(module, wasi.getImportObject()).then(() => null, e => e);

        assert.ok(error instanceof LinkError, `${name}: instantiate() fails, too`);
        assert.ok(error.message.includes(`#${version}#${name} `), error.message);

        // The program can supply it.
        const wasiImport = { ...wasi.wasiImport, [name]: () => 6 };

        assert.eq(new Instance(module, { [version]: wasiImport }).exports.run(), 6);
    }

    assert.eq(new Instance(newModule(version, 'sched_yield'), wasi.getImportObject()).exports.run(), 0);
}
