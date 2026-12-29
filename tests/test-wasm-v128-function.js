// JS has no values of type v128, so it can't call a function that takes or returns one. As in
// Node.js that is a TypeError, and the function doesn't run (NJS-384).

import assert from 'neko:assert';

// (module (global $calls (export "calls") (mut i32) (i32.const 0))
//         (func $count (global.set $calls (i32.add (global.get $calls) (i32.const 1))))
//         (func (export "param") (param v128) (call $count))
//         (func (export "result") (result v128) (call $count) (v128.const i32x4 0 0 0 0))
//         (func (export "between") (param i32 v128 funcref) (result i32) (call $count) (local.get 0))
//         (func (export "local") (result i32) (local v128) (call $count) (i32.const 1)))
const bytes = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 23, 5, 96, 0, 0, 96, 1, 123, 0, 96, 0, 1, 123, 96, 3, 127, 123, 112, 1, 127, 96, 0, 1, 127,
    3, 6, 5, 0, 1, 2, 3, 4,
    6, 6, 1, 127, 1, 65, 0, 11,
    7, 44, 5, 5, 99, 97, 108, 108, 115, 3, 0, 5, 112, 97, 114, 97, 109, 0, 1, 6, 114, 101, 115, 117,
    108, 116, 0, 2, 7, 98, 101, 116, 119, 101, 101, 110, 0, 3, 5, 108, 111, 99, 97, 108, 0, 4,
    10, 55, 5, 9, 0, 35, 0, 65, 1, 106, 36, 0, 11, 4, 0, 16, 0, 11, 22, 0, 16, 0, 253, 12, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 11, 6, 0, 16, 0, 32, 0, 11, 8, 1, 1, 123, 16, 0, 65, 1, 11,
]);

// WAMR has no SIMD on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    const { calls, param, result, between, local } = (await WebAssembly.instantiate(bytes)).instance.exports;

    for (const args of [ [], [ 1 ], [ 1n ], [ null ], [ {} ] ]) {
        assert.throws(() => param(...args), TypeError);
        assert.throws(() => result(...args), TypeError);
        assert.throws(() => between(1, ...args), TypeError);
        assert.throws(() => between(1, ...args, null), TypeError);
    }

    assert.eq(calls.value, 0, 'nothing has run');
    assert.eq(local(), 1, 'a local variable of the type is no problem');
    assert.eq(calls.value, 1);
}
