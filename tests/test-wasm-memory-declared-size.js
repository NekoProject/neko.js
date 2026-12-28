// A memory has the size that the module declares, also if the module exports
// __heap_base and __data_end and never asks for the size. WAMR can shrink such a
// memory to what lies below __heap_base (NJS-86).

import assert from 'neko:assert';

// (module (memory (export "m") 2)
//         (global (mut i32) (i32.const 70000))
//         (global (export "__data_end") i32 (i32.const 4000))
//         (global (export "__heap_base") i32 (i32.const 70000)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    5, 3, 1, 0, 2,
    6, 21, 3, 127, 1, 65, 240, 162, 4, 11, 127, 0, 65, 160, 31, 11, 127, 0, 65, 240, 162, 4, 11,
    7, 32, 3, 1, 109, 2, 0, 10, 95, 95, 100, 97, 116, 97, 95, 101, 110, 100, 3, 1, 11, 95, 95, 104, 101,
    97, 112, 95, 98, 97, 115, 101, 3, 2,
]));
const { m } = new WebAssembly.Instance(module).exports;

assert.eq(m.buffer.byteLength, 2 * 65536);
assert.eq(m.grow(1), 2, 'JS can grow it');
assert.eq(m.buffer.byteLength, 3 * 65536);

// The same for an imported memory: it is checked against the declaration.
{
    // (module (import "env" "m" (memory 2))
    //         (global (mut i32) (i32.const 70000))
    //         (global (export "__data_end") i32 (i32.const 4000))
    //         (global (export "__heap_base") i32 (i32.const 70000)))
    const importer = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 2,
        6, 21, 3, 127, 1, 65, 240, 162, 4, 11, 127, 0, 65, 160, 31, 11, 127, 0, 65, 240, 162, 4, 11,
        7, 28, 2, 10, 95, 95, 100, 97, 116, 97, 95, 101, 110, 100, 3, 1, 11, 95, 95, 104, 101, 97, 112, 95,
        98, 97, 115, 101, 3, 2,
    ]));
    const { LinkError, Memory } = WebAssembly;

    assert.throws(() => new WebAssembly.Instance(importer, { env: { m: new Memory({ initial: 1 }) } }), LinkError);
    new WebAssembly.Instance(importer, { env: { m: new Memory({ initial: 2 }) } });
}
