// JS has no value for a v128, so calling an imported JS function that takes or returns one throws
// a TypeError. The module can still be instantiated, and its other functions work (NJS-501).

import assert from 'neko:assert';

// WAMR has no SIMD on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    // (module (type $mixed (func (param externref v128 i32) (result funcref v128 externref)))
    //         (type $many
    //             (func (param v128 v128 v128 v128 v128 v128 v128 v128 v128 v128
    //                          v128 v128 v128 v128 v128 v128 v128 v128 v128 v128)
    //                   (result v128 v128 v128 v128 v128 v128 v128 v128 v128 v128
    //                           v128 v128 v128 v128 v128 v128 v128 v128 v128 v128)))
    //         (import "env" "js" (func $take (param v128)))
    //         (import "env" "js" (func $give (result v128)))
    //         (import "env" "js" (func $second (result i32 v128)))
    //         (import "env" "js" (func $mixed (type $mixed)))
    //         (import "env" "js" (func $many (type $many)))
    //         (import "env" "js" (func $number (param i32) (result i32)))
    //         (table 1 funcref)
    //         (elem (i32.const 0) func $give)
    //         (func (export "take") (local v128) (call $take (local.get 0)))
    //         (func (export "give") (drop (call $give)))
    //         (func (export "giveIndirect") (drop (call_indirect (result v128) (i32.const 0))))
    //         (func (export "second") (call $second) (drop) (drop))
    //         (func (export "mixed") (param externref) (local v128)
    //             (call $mixed (local.get 0) (local.get 1) (i32.const 1)) (drop) (drop) (drop))
    //         (func (export "many") (local v128)
    //             (call $many
    //                 (local.get 0) (local.get 0) (local.get 0) (local.get 0) (local.get 0)
    //                 (local.get 0) (local.get 0) (local.get 0) (local.get 0) (local.get 0)
    //                 (local.get 0) (local.get 0) (local.get 0) (local.get 0) (local.get 0)
    //                 (local.get 0) (local.get 0) (local.get 0) (local.get 0) (local.get 0))
    //             (drop) (drop) (drop) (drop) (drop) (drop) (drop) (drop) (drop) (drop)
    //             (drop) (drop) (drop) (drop) (drop) (drop) (drop) (drop) (drop) (drop))
    //         (func (export "number") (param i32) (result i32) (call $number (local.get 0))))
    const module = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 78, 8, 96, 3, 111, 123, 127, 3, 112, 123, 111, 96, 20, 123, 123, 123, 123, 123, 123, 123, 123,
        123, 123, 123, 123, 123, 123, 123, 123, 123, 123, 123, 123, 20, 123, 123, 123, 123, 123, 123, 123,
        123, 123, 123, 123, 123, 123, 123, 123, 123, 123, 123, 123, 123, 96, 1, 123, 0, 96, 0, 1, 123, 96,
        0, 2, 127, 123, 96, 1, 127, 1, 127, 96, 0, 0, 96, 1, 111, 0,
        2, 55, 6, 3, 101, 110, 118, 2, 106, 115, 0, 2, 3, 101, 110, 118, 2, 106, 115, 0, 3, 3, 101, 110,
        118, 2, 106, 115, 0, 4, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 2, 106, 115, 0, 1, 3,
        101, 110, 118, 2, 106, 115, 0, 5,
        3, 8, 7, 6, 6, 6, 6, 7, 6, 5,
        4, 4, 1, 112, 0, 1,
        7, 63, 7, 4, 116, 97, 107, 101, 0, 6, 4, 103, 105, 118, 101, 0, 7, 12, 103, 105, 118, 101, 73, 110,
        100, 105, 114, 101, 99, 116, 0, 8, 6, 115, 101, 99, 111, 110, 100, 0, 9, 5, 109, 105, 120, 101, 100,
        0, 10, 4, 109, 97, 110, 121, 0, 11, 6, 110, 117, 109, 98, 101, 114, 0, 12,
        9, 7, 1, 0, 65, 0, 11, 1, 1,
        10, 122, 7, 8, 1, 1, 123, 32, 0, 16, 0, 11, 5, 0, 16, 1, 26, 11, 8, 0, 65, 0, 17, 3, 0, 26, 11, 6,
        0, 16, 2, 26, 26, 11, 15, 1, 1, 123, 32, 0, 32, 1, 65, 1, 16, 3, 26, 26, 26, 11, 66, 1, 1, 123, 32,
        0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 32, 0,
        32, 0, 32, 0, 32, 0, 32, 0, 32, 0, 16, 4, 26, 26, 26, 26, 26, 26, 26, 26, 26, 26, 26, 26, 26, 26,
        26, 26, 26, 26, 26, 26, 11, 6, 0, 32, 0, 16, 5, 11,
    ]));
    let calls = 0;

    const { exports } = new WebAssembly.Instance(module, { env: {
        js(n) {
            calls++;

            return n + 1;
        },
    } });

    for (const name of [ 'take', 'give', 'giveIndirect', 'second', 'mixed', 'many' ]) {
        assert.throws(() => exports[name]({}), TypeError, name);
        assert.eq(calls, 0, `${name}: the JS function is not called`);
    }

    assert.eq(exports.number(1), 2, 'the import of the same name without a v128 works');
    assert.eq(calls, 1);
}
