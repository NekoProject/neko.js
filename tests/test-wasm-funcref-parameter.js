// An exported function takes null or any WebAssembly function as a funcref, also one of
// another instance (NJS-384).

import assert from 'neko:assert';

const { Instance } = WebAssembly;

// (module (type $number (func (result i32)))
//         (import "env" "js" (func $js (result i32)))
//         (table $t (export "t") 3 funcref)
//         (global $g (export "g") (mut funcref) (ref.null func))
//         (func $hidden (result i32) (i32.const 1))
//         (func (export "visible") (result i32) (i32.const 2))
//         (elem (table $t) (i32.const 0) func $hidden $js)
//         (func (export "id") (param funcref) (result funcref) (local.get 0))
//         (func (export "isNull") (param funcref) (result i32) (ref.is_null (local.get 0)))
//         (func (export "store") (param funcref)
//             (global.set $g (local.get 0))
//             (table.set $t (i32.const 2) (local.get 0)))
//         (func (export "call") (param funcref) (result i32)
//             (table.set $t (i32.const 2) (local.get 0))
//             (call_indirect $t (type $number) (i32.const 2)))
//         (func (export "many") (param i64 i64 i64 i64 i64 i64 i64 i64 funcref externref i32 funcref)
//             (result funcref i32 externref funcref)
//             (local.get 11) (local.get 10) (local.get 9) (local.get 8)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 38, 5, 96, 0, 1, 127, 96, 1, 112, 1, 112, 96, 1, 112, 1, 127, 96, 1, 112, 0, 96, 12, 126, 126,
    126, 126, 126, 126, 126, 126, 112, 111, 127, 112, 4, 112, 127, 111, 112,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 8, 7, 0, 0, 1, 2, 3, 2, 4,
    4, 4, 1, 112, 0, 3,
    6, 6, 1, 112, 1, 208, 112, 11,
    7, 55, 8, 1, 116, 1, 0, 1, 103, 3, 0, 7, 118, 105, 115, 105, 98, 108, 101, 0, 2, 2, 105, 100, 0, 3,
    6, 105, 115, 78, 117, 108, 108, 0, 4, 5, 115, 116, 111, 114, 101, 0, 5, 4, 99, 97, 108, 108, 0, 6,
    4, 109, 97, 110, 121, 0, 7,
    9, 10, 1, 2, 0, 65, 0, 11, 0, 2, 1, 0,
    10, 60, 7, 4, 0, 65, 1, 11, 4, 0, 65, 2, 11, 4, 0, 32, 0, 11, 5, 0, 32, 0, 209, 11, 12, 0, 32, 0,
    36, 0, 65, 2, 32, 0, 38, 0, 11, 13, 0, 65, 2, 32, 0, 38, 0, 65, 2, 17, 0, 0, 11, 10, 0, 32, 11, 32,
    10, 32, 9, 32, 8, 11,
]));

const create = number => new Instance(module, { env: { js: () => number } }).exports;
const a = create(3);
const b = create(4);

// Native code used to fail here without an exception. Uncaught, that ends the program with exit
// code 0, as if the test had passed.
try {
    assert.is(a.id(null), null);
} catch (e) {
    assert.fail(`a call with a funcref throws ${String(e)}`);
}

const functions = [
    [ 'an export', a.visible, 2 ],
    [ 'a function that is not exported', a.t.get(0), 1 ],
    [ 'an imported function', a.t.get(1), 3 ],
    [ 'an export of another instance', b.visible, 2 ],
    [ 'a function of another instance that is not exported', b.t.get(0), 1 ],
    [ 'a function that another instance imports', b.t.get(1), 4 ],
];

for (const [ name, f, number ] of functions) {
    assert.is(a.id(f), f, `${name}: returned`);
    assert.eq(a.isNull(f), 0, `${name}: not null`);
    a.store(f);
    assert.is(a.g.value, f, `${name}: in a global`);
    assert.is(a.t.get(2), f, `${name}: in a table`);
    assert.eq(a.call(f), number, `${name}: called`);
}

for (const f of [ a.id, b.id, b.many ]) {
    assert.is(a.id(f), f, 'a function that takes a funcref itself');
}

assert.eq(a.isNull(null), 1);
a.store(null);
assert.is(a.g.value, null);
assert.is(a.t.get(2), null);
assert.throws(() => a.call(null), WebAssembly.RuntimeError);
assert.is(a.id(a.visible, 'one more'), a.visible, 'an argument too many is ignored');

const value = {};
const numbers = Array(8).fill(1n);

for (const [ first, second ] of [ [ a.visible, b.visible ], [ null, b.id ], [ a.id, null ] ]) {
    const results = a.many(...numbers, first, value, 7, second);

    assert.eq(results.length, 4);
    assert.is(results[0], second);
    assert.eq(results[1], 7);
    assert.is(results[2], value);
    assert.is(results[3], first);
}

// The function that is called through a table takes and returns funcrefs, too.
// (module (type $id (func (param funcref) (result funcref)))
//         (table $t (export "t") 1 funcref)
//         (func (export "id") (param funcref) (result funcref)
//             (call_indirect $t (type $id) (local.get 0) (i32.const 0))))
const caller = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 6, 1, 96, 1, 112, 1, 112,
    3, 2, 1, 0,
    4, 4, 1, 112, 0, 1,
    7, 10, 2, 1, 116, 1, 0, 2, 105, 100, 0, 0,
    10, 11, 1, 9, 0, 32, 0, 65, 0, 17, 0, 0, 11,
]));
{
    const { t, id } = new Instance(caller).exports;

    t.set(0, a.id);
    assert.is(id(b.visible), b.visible, 'through a function of another instance');
    assert.is(id(null), null);
    t.set(0, id);
    assert.throws(() => id(null), Error, 'endless recursion');
}
