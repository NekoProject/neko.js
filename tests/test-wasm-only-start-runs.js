// Instantiating a module runs its start function and no export. __wasm_call_ctors,
// __post_instantiate and _initialize are up to the loader, which would run the constructors
// of a C++ program a second time (NJS-381).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const string = text => [ text.length, ...new TextEncoder().encode(text) ];
const section = (id, content) => [ id, content.length, ...content ];

// (module
//   (import "wasi_snapshot_preview1" "proc_exit" (func (param i32)))    ;; if hasImport
//   (memory (export "memory") 1)
//   (global $n (export "n") (mut i32) (i32.const 0))
//   (func $f (export "<name>") (global.set $n (i32.add (global.get $n) (i32.const 1))))
//   (start $f))                                                         ;; if hasStart
function newModule(name, hasImport, hasStart) {
    const f = hasImport ? 1 : 0;

    return new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [ 2, 96, 0, 0, 96, 1, 127, 0 ]),
        ...hasImport ? section(2, [ 1, ...string('wasi_snapshot_preview1'), ...string('proc_exit'), 0, 1 ]) : [],
        ...section(3, [ 1, 0 ]),
        ...section(5, [ 1, 0, 1 ]),
        ...section(6, [ 1, 127, 1, 65, 0, 11 ]),
        ...section(7, [ 3, ...string('memory'), 2, 0, ...string('n'), 3, 0, ...string(name), 0, f ]),
        ...hasStart ? section(8, [ f ]) : [],
        ...section(10, [ 1, 9, 0, 35, 0, 65, 1, 106, 36, 0, 11 ]),
    ]));
}

const imports = {
    'no import': () => undefined,
    'an import from JS': () => ({ wasi_snapshot_preview1: { proc_exit() {} } }),
    'an import from neko:wasi': () => new WASI({ version: 'wasi_snapshot_preview1' }).getImportObject(),
};

for (const name of [ '__wasm_call_ctors', '__post_instantiate', '_initialize' ]) {
    for (const [ description, newImports ] of Object.entries(imports)) {
        for (const hasStart of [ false, true ]) {
            const importObject = newImports();
            const module = newModule(name, importObject !== undefined, hasStart);
            const { exports } = new WebAssembly.Instance(module, importObject);
            const runs = hasStart ? 1 : 0;
            const where = `${name} with ${description}${hasStart ? ' and a start function' : ''}`;

            assert.eq(exports.n.value, runs, `${where}: after the instantiation`);
            exports[name]();
            assert.eq(exports.n.value, runs + 1, `${where}: after the call`);
        }
    }
}
