// An exported function that returns a funcref gives JS the function, always the same object
// for the same function (NJS-384).

import assert from 'neko:assert';

// (module (table $t (export "t") 2 funcref)
//         (func $a (result i32) (i32.const 1))
//         (func $b (result i32) (i32.const 2))
//         (func $c (result i32) (i32.const 3))
//         (func $visible (export "visible") (result i32) (i32.const 4))
//         (func $d (param funcref) (result funcref) (local.get 0))
//         (elem (table $t) (i32.const 0) func $b)
//         (elem declare func $a $c $visible $d)
//         (func (export "getNull") (result funcref) (ref.null func))
//         (func (export "getVisible") (result funcref) (ref.func $visible))
//         (func (export "getA") (result funcref) (ref.func $a))
//         (func (export "getB") (result funcref) (table.get $t (i32.const 0)))
//         (func (export "getD") (result funcref) (ref.func $d))
//         (func (export "getEmpty") (result funcref) (table.get $t (i32.const 1)))
//         (func (export "twice") (param externref) (result funcref externref funcref i32)
//             (ref.func $c) (local.get 0) (ref.func $c) (i32.const 5))
//         (func (export "value") (param funcref) (result externref) (ref.null extern))
//         (func (export "values") (param funcref externref) (result externref i32)
//             (local.get 1) (i32.const 6)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 34, 6, 96, 0, 1, 127, 96, 1, 112, 1, 112, 96, 0, 1, 112, 96, 1, 111, 4, 112, 111, 112, 127, 96,
    1, 112, 1, 111, 96, 2, 112, 111, 2, 111, 127,
    3, 15, 14, 0, 0, 0, 0, 1, 2, 2, 2, 2, 2, 2, 3, 4, 5,
    4, 4, 1, 112, 0, 2,
    7, 95, 11, 1, 116, 1, 0, 7, 118, 105, 115, 105, 98, 108, 101, 0, 3, 7, 103, 101, 116, 78, 117, 108,
    108, 0, 5, 10, 103, 101, 116, 86, 105, 115, 105, 98, 108, 101, 0, 6, 4, 103, 101, 116, 65, 0, 7, 4,
    103, 101, 116, 66, 0, 8, 4, 103, 101, 116, 68, 0, 9, 8, 103, 101, 116, 69, 109, 112, 116, 121, 0,
    10, 5, 116, 119, 105, 99, 101, 0, 11, 5, 118, 97, 108, 117, 101, 0, 12, 6, 118, 97, 108, 117, 101,
    115, 0, 13,
    9, 16, 2, 2, 0, 65, 0, 11, 0, 1, 1, 3, 0, 4, 0, 2, 3, 4,
    10, 83, 14, 4, 0, 65, 1, 11, 4, 0, 65, 2, 11, 4, 0, 65, 3, 11, 4, 0, 65, 4, 11, 4, 0, 32, 0, 11, 4,
    0, 208, 112, 11, 4, 0, 210, 3, 11, 4, 0, 210, 0, 11, 6, 0, 65, 0, 37, 0, 11, 4, 0, 210, 4, 11, 6, 0,
    65, 1, 37, 0, 11, 10, 0, 210, 2, 32, 0, 210, 2, 65, 5, 11, 4, 0, 208, 111, 11, 6, 0, 32, 1, 65, 6,
    11,
]));
const { exports } = new WebAssembly.Instance(module);
const { t } = exports;

assert.is(exports.getNull(), null);
assert.is(exports.getEmpty(), null);
assert.is(exports.getVisible(), exports.visible);

const a = exports.getA();

assert.eq(typeof a, 'function');
assert.eq(a(), 1);
assert.is(exports.getA(), a);
t.set(1, a);
assert.is(t.get(1), a, 'a table has the same object');

const b = exports.getB();

assert.eq(b(), 2);
assert.is(t.get(0), b, 'a table gives the same object');

// A function that JS sees for the first time in these results
const value = [ 1, 2 ];
const results = exports.twice(value);

assert.eq(results.length, 4);
assert.eq(results[0](), 3);
assert.is(results[1], value, 'an array is a value like any other');
assert.is(results[2], results[0]);
assert.eq(results[3], 5);
assert.is(exports.twice(null)[0], results[0]);

// It takes and returns funcrefs, and isn't exported.
const d = exports.getD();

assert.is(d(a), a);
assert.is(d(d), d);
assert.is(d(null), null);
assert.throws(() => d(() => 1), TypeError);

// Only the argument is a funcref.
assert.is(exports.value(a), null);
assert.is(exports.values(a, value)[0], value);
assert.eq(exports.values(a, value)[1], 6);
