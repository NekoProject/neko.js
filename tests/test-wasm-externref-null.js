// Only null is a null reference: undefined is a value like any other, also for an argument that
// is missing (NJS-390, NJS-260).

import assert from 'neko:assert';

// (module (table $t (export "t") 1 externref)
//         (global $g (export "g") (mut externref) (ref.null extern))
//         (func (export "pass") (param externref) (result externref) (local.get 0))
//         (func (export "isNull") (param externref) (result i32) (ref.is_null (local.get 0)))
//         (func (export "elementIsNull") (result i32) (ref.is_null (table.get $t (i32.const 0))))
//         (func (export "globalIsNull") (result i32) (ref.is_null (global.get $g)))
//         (func (export "swap") (param externref externref) (result externref externref)
//             (local.get 1) (local.get 0)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 22, 4, 96, 1, 111, 1, 111, 96, 1, 111, 1, 127, 96, 0, 1, 127, 96, 2, 111, 111, 2, 111, 111,
    3, 6, 5, 0, 1, 2, 2, 3,
    4, 4, 1, 111, 0, 1,
    6, 6, 1, 111, 1, 208, 111, 11,
    7, 63, 7, 1, 116, 1, 0, 1, 103, 3, 0, 4, 112, 97, 115, 115, 0, 0, 6, 105, 115, 78, 117, 108, 108, 0,
    1, 13, 101, 108, 101, 109, 101, 110, 116, 73, 115, 78, 117, 108, 108, 0, 2, 12, 103, 108, 111, 98,
    97, 108, 73, 115, 78, 117, 108, 108, 0, 3, 4, 115, 119, 97, 112, 0, 4,
    10, 33, 5, 4, 0, 32, 0, 11, 5, 0, 32, 0, 209, 11, 7, 0, 65, 0, 37, 0, 209, 11, 5, 0, 35, 0, 209, 11,
    6, 0, 32, 1, 32, 0, 11,
]));

const { t, g, pass, isNull, elementIsNull, globalIsNull, swap } = new WebAssembly.Instance(module).exports;

for (const value of [ null, undefined, 0, false, '', 'text', NaN, 1n, Symbol('s'), {} ]) {
    const expected = value === null ? 1 : 0;

    assert.is(pass(value), value, 'an argument and a result');
    assert.eq(isNull(value), expected);

    t.set(0, value);
    assert.is(t.get(0), value, 'an element');
    assert.eq(elementIsNull(), expected);

    g.value = value;
    assert.is(g.value, value, 'a global');
    assert.eq(globalIsNull(), expected);
}

assert.is(pass(), undefined, 'a missing argument');
assert.eq(isNull(), 0);
assert.eq(swap(null), [ undefined, null ]);
assert.eq(swap(undefined, null), [ null, undefined ]);

t.set(0);
assert.is(t.get(0), undefined, 'Table.set without a value');
assert.eq(elementIsNull(), 0);
