// A Memory can only be imported if its size and its maximum satisfy what the
// module declares (NJS-86).

import assert from 'neko:assert';

const { LinkError, Memory } = WebAssembly;

// (module (import "env" "m" (memory 2))
//         (func (export "size") (result i32) (memory.size)))
const two = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 2,
    3, 2, 1, 0,
    7, 8, 1, 4, 115, 105, 122, 101, 0, 0,
    10, 6, 1, 4, 0, 63, 0, 11,
]));
// (module (import "env" "m" (memory 1 2))
//         (func (export "size") (result i32) (memory.size)))
const oneToTwo = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 109, 2, 1, 1, 2,
    3, 2, 1, 0,
    7, 8, 1, 4, 115, 105, 122, 101, 0, 0,
    10, 6, 1, 4, 0, 63, 0, 11,
]));
const newInstance = (module, m) => new WebAssembly.Instance(module, { env: { m } }).exports;

{
    const m = new Memory({ initial: 1 });
    const { buffer } = m;

    new Uint8Array(buffer)[0] = 6;
    assert.throws(() => newInstance(two, m), LinkError, 'fewer pages than declared');
    assert.is(m.buffer, buffer, 'a failed import does not change the Memory');
    assert.eq(new Uint8Array(buffer)[0], 6);

    // What counts is the current size, and not the one at the beginning.
    m.grow(1);
    assert.eq(newInstance(two, m).size(), 2, 'enough pages after growing');
}

assert.eq(newInstance(two, new Memory({ initial: 3, maximum: 9 })).size(), 3,
    'a maximum that the module does not ask for');

assert.throws(() => newInstance(oneToTwo, new Memory({ initial: 1 })), LinkError, 'no maximum');
assert.throws(() => newInstance(oneToTwo, new Memory({ initial: 1, maximum: 3 })), LinkError, 'a larger maximum');
assert.eq(newInstance(oneToTwo, new Memory({ initial: 1, maximum: 2 })).size(), 1, 'the same maximum');
assert.eq(newInstance(oneToTwo, new Memory({ initial: 1, maximum: 1 })).size(), 1, 'a smaller maximum');

// The Memory that a module exports has the limits that this module declares.
{
    // (module (memory (export "m") 1))
    const exportsOne = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        5, 3, 1, 0, 1,
        7, 5, 1, 1, 109, 2, 0,
    ]));
    // (module (memory (export "m") 1 2))
    const exportsOneToTwo = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        5, 4, 1, 1, 1, 2,
        7, 5, 1, 1, 109, 2, 0,
    ]));
    assert.throws(() => newInstance(oneToTwo, new WebAssembly.Instance(exportsOne).exports.m), LinkError,
        'an exported Memory without a maximum');
    assert.eq(newInstance(oneToTwo, new WebAssembly.Instance(exportsOneToTwo).exports.m).size(), 1,
        'an exported Memory with the same maximum');
}
