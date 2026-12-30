// JS has no values of type v128. As in Node.js, reading or writing the value of a Global of this
// type is a TypeError (NJS-487).

import assert from 'neko:assert';

// (module (global $m (export "mutable") (mut v128) (v128.const i32x4 9 0 0 0))
//         (global (export "immutable") v128 (v128.const i32x4 9 0 0 0))
//         (func (export "get") (result i32) (i32x4.extract_lane 0 (global.get $m))))
const bytes = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 2, 1, 0,
    6, 43, 2,
    123, 1, 253, 12, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 11,
    123, 0, 253, 12, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 11,
    7, 29, 3, 7, 109, 117, 116, 97, 98, 108, 101, 3, 0, 9, 105, 109, 109, 117, 116, 97, 98, 108, 101, 3, 1,
    3, 103, 101, 116, 0, 0,
    10, 9, 1, 7, 0, 35, 0, 253, 27, 0, 11,
]);

// WAMR has no SIMD on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    const { mutable, immutable, get } = (await WebAssembly.instantiate(bytes)).instance.exports;

    for (const g of [ mutable, immutable ]) {
        assert.throws(() => g.value, TypeError);
        assert.throws(() => g.valueOf(), TypeError);
        assert.throws(() => +g, TypeError);

        for (const value of [ 1, 1n, null, undefined, {} ]) {
            assert.throws(() => {
                g.value = value;
            }, TypeError);
        }
    }

    assert.eq(get(), 9, 'the module still has its value');
}
