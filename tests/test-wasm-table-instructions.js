// The table instructions copy functions of other instances like the module's own ones, and
// null elements of a segment are null (NJS-89).

import assert from 'neko:assert';

// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 4 funcref))
//         (import "env" "x" (global $x i32))
//         (table $own (export "own") 4 funcref)
//         (func $f (export "f") (type $number) (global.get $x))
//         (elem (table $own) (i32.const 0) funcref (ref.null func) (ref.func $f))
//         (elem $segment funcref (ref.func $f) (ref.null func) (ref.func $f))
//         (func (export "copyOut") (param i32 i32 i32)
//             (table.copy $own $t (local.get 0) (local.get 1) (local.get 2)))
//         (func (export "copyBack") (param i32 i32 i32)
//             (table.copy $t $own (local.get 0) (local.get 1) (local.get 2)))
//         (func (export "init") (param i32 i32 i32)
//             (table.init $t $segment (local.get 0) (local.get 1) (local.get 2)))
//         (func (export "fillFrom") (param i32 i32 i32)
//             (table.fill $t (local.get 0) (table.get $t (local.get 1)) (local.get 2)))
//         (func (export "growFrom") (param i32 i32) (result i32)
//             (table.grow $t (table.get $t (local.get 0)) (local.get 1)))
//         (func (export "isNull") (param i32) (result i32)
//             (ref.is_null (table.get $t (local.get 0))))
//         (func (export "callOwn") (param i32) (result i32)
//             (call_indirect $own (type $number) (local.get 0))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 22, 4, 96, 0, 1, 127, 96, 3, 127, 127, 127, 0, 96, 2, 127, 127, 1, 127, 96, 1, 127, 1, 127,
    2, 20, 2, 3, 101, 110, 118, 1, 116, 1, 112, 0, 4, 3, 101, 110, 118, 1, 120, 3, 127, 0,
    3, 9, 8, 0, 1, 1, 1, 1, 2, 3, 3,
    4, 4, 1, 112, 0, 4,
    7, 80, 9, 3, 111, 119, 110, 1, 1, 1, 102, 0, 0, 7, 99, 111, 112, 121, 79, 117, 116, 0, 1, 8, 99,
    111, 112, 121, 66, 97, 99, 107, 0, 2, 4, 105, 110, 105, 116, 0, 3, 8, 102, 105, 108, 108, 70, 114,
    111, 109, 0, 4, 8, 103, 114, 111, 119, 70, 114, 111, 109, 0, 5, 6, 105, 115, 78, 117, 108, 108, 0,
    6, 7, 99, 97, 108, 108, 79, 119, 110, 0, 7,
    9, 26, 2, 6, 1, 65, 0, 11, 112, 2, 208, 112, 11, 210, 0, 11, 5, 112, 3, 210, 0, 11, 208, 112, 11,
    210, 0, 11,
    10, 87, 8, 4, 0, 35, 0, 11, 12, 0, 32, 0, 32, 1, 32, 2, 252, 14, 1, 0, 11, 12, 0, 32, 0, 32, 1, 32,
    2, 252, 14, 0, 1, 11, 12, 0, 32, 0, 32, 1, 32, 2, 252, 12, 1, 0, 11, 13, 0, 32, 0, 32, 1, 37, 0, 32,
    2, 252, 17, 0, 11, 11, 0, 32, 0, 37, 0, 32, 1, 252, 15, 0, 11, 7, 0, 32, 0, 37, 0, 209, 11, 7, 0,
    32, 0, 17, 0, 1, 11,
]));

const t = new WebAssembly.Table({ element: 'anyfunc', initial: 4 });
const newInstance = x => new WebAssembly.Instance(module, { env: { t, x } }).exports;
const a = newInstance(1);
const b = newInstance(2);
const c = new WebAssembly.Instance(module, { env: { t: new WebAssembly.Table({ element: 'anyfunc', initial: 4 }), x: 3 } }).exports;
const names = new Map([ [ a.f, 'a' ], [ b.f, 'b' ], [ c.f, 'c' ], [ null, '-' ] ]);
const show = table => Array.from({ length: table.length }, (_, i) => names.get(table.get(i))).join('');

assert.eq([ show(a.own), show(b.own) ], [ '-a--', '-b--' ], 'a segment that is written at once');
assert.eq(show(t), '----');

a.init(0, 0, 3);
assert.eq(show(t), 'a-a-', 'table.init');
b.init(1, 1, 2);
assert.eq(show(t), 'a-b-', 'table.init in another instance');
t.set(3, c.f);
assert.eq([ a.isNull(0), a.isNull(1), a.isNull(2), a.isNull(3) ], [ 0, 1, 0, 0 ], 'ref.is_null');

a.copyOut(0, 0, 4);
assert.eq(show(a.own), 'a-bc', 'table.copy to an own table');
assert.eq([ a.callOwn(0), a.callOwn(2), a.callOwn(3) ], [ 1, 2, 3 ], 'which the module can call');
a.own.set(1, b.f);
a.copyBack(0, 1, 3);
assert.eq(show(t), 'bbcc', 'table.copy from it');

b.fillFrom(0, 2, 1);
assert.eq(show(t), 'cbcc', 'table.fill');
assert.eq(b.growFrom(1, 3), 4);
assert.eq(show(t), 'cbccbbb', 'table.grow');

for (const f of [ () => a.init(5, 0, 3), () => a.init(0, 1, 3), () => a.copyOut(2, 0, 3), () => a.fillFrom(6, 0, 2) ]) {
    assert.throws(f, WebAssembly.RuntimeError, 'out of bounds');
}

assert.eq([ show(t), show(a.own) ], [ 'cbccbbb', 'abbc' ], 'nothing has changed');
