// grow() stores its second argument in the new elements of a table that a module exports. It
// was ignored (NJS-205).

import assert from 'neko:assert';

// (module (type $binary (func (param i32 i32) (result i32)))
//         (table $functions (export "functions") 1 funcref)
//         (table $values (export "values") 1 externref)
//         (func (export "add") (type $binary) (i32.add (local.get 0) (local.get 1)))
//         (func (export "callAt") (param i32) (result i32)
//             (call_indirect $functions (type $binary) (i32.const 20) (i32.const 22) (local.get 0)))
//         (func (export "valueAt") (param i32) (result externref)
//             (table.get $values (local.get 0))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 17, 3, 96, 2, 127, 127, 1, 127, 96, 1, 127, 1, 127, 96, 1, 127, 1, 111,
    3, 4, 3, 0, 1, 2,
    4, 7, 2, 112, 0, 1, 111, 0, 1,
    7, 47, 5, 9, 102, 117, 110, 99, 116, 105, 111, 110, 115, 1, 0, 6, 118, 97, 108, 117, 101, 115, 1, 1,
    3, 97, 100, 100, 0, 0, 6, 99, 97, 108, 108, 65, 116, 0, 1, 7, 118, 97, 108, 117, 101, 65, 116, 0, 2,
    10, 28, 3, 7, 0, 32, 0, 32, 1, 106, 11, 11, 0, 65, 20, 65, 22, 32, 0, 17, 0, 0, 11, 6, 0, 32, 0, 37,
    1, 11,
]));

{
    const { functions, add, callAt } = new WebAssembly.Instance(module).exports;

    assert.eq(functions.grow(2, add), 1);
    assert.is(functions.get(0), null, 'the old element is unchanged');
    assert.is(functions.get(1), add);
    assert.is(functions.get(2), add);
    assert.eq(callAt(2), 42, 'the module can call it');

    functions.grow(1, null);
    functions.grow(1);
    assert.is(functions.get(3), null);
    assert.is(functions.get(4), null, 'without a value, the new elements are null');
}

{
    const { values, valueAt } = new WebAssembly.Instance(module).exports;
    const o = {};

    assert.eq(values.grow(2, o), 1);
    assert.is(values.get(0), null, 'the old element is unchanged');
    assert.is(values.get(1), o);
    assert.is(valueAt(2), o, 'the module can read it');

    values.grow(1, null);
    values.grow(1);
    assert.is(values.get(3), null);
    assert.is(values.get(4), undefined, 'without a value, the new elements are undefined');
}
