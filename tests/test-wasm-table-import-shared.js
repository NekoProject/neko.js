// A module uses the Table that it imports instead of a table of its own, so JS and every
// instance that imports it read, write and grow the same one (NJS-89).

import assert from 'neko:assert';

// (module (import "js" "t" (table $t 2 funcref))
//         (type $number (func (result i32)))
//         (import "js" "id" (global $id i32))
//         (func $id (export "id") (type $number) (global.get $id))
//         (func (export "callAt") (param i32) (result i32)
//             (call_indirect $t (type $number) (local.get 0)))
//         (func (export "putId") (param i32)
//             (table.set $t (local.get 0) (ref.func $id)))
//         (func (export "size") (result i32) (table.size $t))
//         (func (export "grow") (param i32) (result i32)
//             (table.grow $t (ref.func $id) (local.get 0))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 14, 3, 96, 0, 1, 127, 96, 1, 127, 1, 127, 96, 1, 127, 0,
    2, 19, 2, 2, 106, 115, 1, 116, 1, 112, 0, 2, 2, 106, 115, 2, 105, 100, 3, 127, 0,
    3, 6, 5, 0, 1, 2, 0, 1,
    7, 37, 5, 2, 105, 100, 0, 0, 6, 99, 97, 108, 108, 65, 116, 0, 1, 5, 112, 117, 116, 73, 100, 0, 2, 4,
    115, 105, 122, 101, 0, 3, 4, 103, 114, 111, 119, 0, 4,
    10, 39, 5, 4, 0, 35, 0, 11, 7, 0, 32, 0, 17, 0, 0, 11, 8, 0, 32, 0, 210, 0, 38, 0, 11, 5, 0, 252,
    16, 0, 11, 9, 0, 210, 0, 32, 0, 252, 15, 0, 11,
]));
const newInstance = (t, id) => new WebAssembly.Instance(module, { js: { t, id } }).exports;

{
    const t = new WebAssembly.Table({ element: 'anyfunc', initial: 3 });
    const other = newInstance(new WebAssembly.Table({ element: 'anyfunc', initial: 2 }), 7);

    t.set(2, other.id);

    const a = newInstance(t, 1);
    const b = newInstance(t, 2);

    assert.eq(t.length, 3, 'the Table keeps its length, whatever the module declares');
    assert.is(t.get(2), other.id, 'and its elements');
    assert.eq([ a.callAt(2), b.callAt(2) ], [ 7, 7 ], 'the instances call what JS put there before the import');

    a.putId(0);
    b.putId(1);
    assert.is(t.get(0), a.id, 'JS sees what an instance wrote');
    assert.eq([ a.callAt(0), a.callAt(1) ], [ 1, 2 ], 'the first instance calls itself and the second one');
    assert.eq([ b.callAt(0), b.callAt(1) ], [ 1, 2 ], 'and so does the second one');

    t.set(0, b.id);
    assert.eq([ a.callAt(0), b.callAt(0) ], [ 2, 2 ], 'the instances see what JS writes');
    t.set(0, null);
    assert.throws(() => a.callAt(0), WebAssembly.RuntimeError);

    // Enough to move it, in all directions
    assert.eq(a.grow(1000), 3);
    assert.eq([ t.length, a.size(), b.size() ], [ 1003, 1003, 1003 ]);
    assert.eq([ b.callAt(1002), t.get(1002)() ], [ 1, 1 ], 'the others see what an instance adds');
    assert.eq(t.grow(5000, other.id), 1003);
    assert.eq([ t.length, a.size(), b.size() ], [ 6003, 6003, 6003 ]);
    assert.eq([ a.callAt(6002), b.callAt(6002) ], [ 7, 7 ], 'the instances see what JS adds');
    assert.eq(b.grow(20_000), 6003);
    assert.eq([ a.callAt(26_002), a.callAt(1), t.length ], [ 2, 2, 26_003 ]);
}

// (module (import "env" "t" (table $a 1 externref))
//         (import "env" "t" (table $b 1 externref))
//         (func (export "write") (param externref) (table.set $a (i32.const 0) (local.get 0)))
//         (func (export "read") (result externref) (table.get $b (i32.const 0)))
//         (func (export "grow") (param i32) (result i32) (table.grow $a (ref.null extern) (local.get 0)))
//         (func (export "size") (result i32) (table.size $b)))
const twice = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 18, 4, 96, 1, 111, 0, 96, 0, 1, 111, 96, 1, 127, 1, 127, 96, 0, 1, 127,
    2, 21, 2, 3, 101, 110, 118, 1, 116, 1, 111, 0, 1, 3, 101, 110, 118, 1, 116, 1, 111, 0, 1,
    3, 5, 4, 0, 1, 2, 3,
    7, 30, 4, 5, 119, 114, 105, 116, 101, 0, 0, 4, 114, 101, 97, 100, 0, 1, 4, 103, 114, 111, 119, 0, 2,
    4, 115, 105, 122, 101, 0, 3,
    10, 33, 4, 8, 0, 65, 0, 32, 0, 38, 0, 11, 6, 0, 65, 0, 37, 1, 11, 9, 0, 208, 111, 32, 0, 252, 15, 0,
    11, 5, 0, 252, 16, 1, 11,
]));

{
    const t = new WebAssembly.Table({ element: 'externref', initial: 1 });
    const { write, read, grow, size } = new WebAssembly.Instance(twice, { env: { t } }).exports;

    write('x');
    assert.eq(read(), 'x', 'a table that is imported twice is one table');
    grow(1000);
    assert.eq(size(), 1001);
    assert.eq(read(), 'x');
}

// (module (type $number (func (result i32)))
//         (table $t (export "t") 2 funcref)
//         (func (export "callAt") (param i32) (result i32)
//             (call_indirect $t (type $number) (local.get 0))))
const owner = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 10, 2, 96, 0, 1, 127, 96, 1, 127, 1, 127,
    3, 2, 1, 1,
    4, 4, 1, 112, 0, 2,
    7, 14, 2, 1, 116, 1, 0, 6, 99, 97, 108, 108, 65, 116, 0, 0,
    10, 9, 1, 7, 0, 32, 0, 17, 0, 0, 11,
]));

{
    const { t, callAt } = new WebAssembly.Instance(owner).exports;
    const a = newInstance(t, 3);

    a.putId(1);
    assert.eq(callAt(1), 3, 'a table that another module exports');
    a.grow(1000);
    assert.eq([ t.length, callAt(1001) ], [ 1002, 3 ]);
    t.set(0, a.callAt);
    assert.throws(() => callAt(0), WebAssembly.RuntimeError, 'a function of another type');
}
