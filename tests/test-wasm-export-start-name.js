// `_start` and `_initialize` are names like any other: a function that a module exports under
// them can have parameters and results or be an import, and the module needs no memory (NJS-471).

import assert from 'neko:assert';

const string = text => [ text.length, ...new TextEncoder().encode(text) ];
const section = (id, content) => [ id, content.length, ...content ];

// (module
//   (import "env" "f" (func $imported (param i32) (result i32)))
//   (memory 1)                                                     ;; if hasMemory
//   (func $defined (param i32) (result i32) (i32.mul (local.get 0) (i32.const 2)))
//   (export "<name>" (func <index>)))
function newBytes(name, index, hasMemory) {
    return new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [ 1, 96, 1, 127, 1, 127 ]),
        ...section(2, [ 1, ...string('env'), ...string('f'), 0, 0 ]),
        ...section(3, [ 1, 0 ]),
        ...hasMemory ? section(5, [ 1, 0, 1 ]) : [],
        ...section(7, [ 1, ...string(name), 0, index ]),
        ...section(10, [ 1, 7, 0, 32, 0, 65, 2, 108, 11 ]),
    ]);
}

for (const name of [ '_start', '_initialize' ]) {
    for (const hasMemory of [ false, true ]) {
        for (const [ index, result ] of [ [ 0, 105 ], [ 1, 10 ] ]) {
            const where = `${index ? 'a defined' : 'an imported'} ${name}, ${hasMemory ? 'a' : 'no'} memory`;
            const bytes = newBytes(name, index, hasMemory);

            assert.ok(WebAssembly.validate(bytes), where);

            const { exports } = new WebAssembly.Instance(new WebAssembly.Module(bytes), { env: { f: n => n + 100 } });

            assert.eq(exports[name](5), result, where);
        }
    }
}
