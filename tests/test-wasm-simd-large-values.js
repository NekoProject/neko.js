// i64x2.all_true takes -(2 ** 63) for a value other than 0, and i32x4.trunc_sat_f32x4_u converts
// numbers of 2 ** 31 and more (NJS-601).

import assert from 'neko:assert';

import data from './wasm/simd-large-values.wasm' with { type: 'bytes' };

// WAMR has no SIMD on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(data));
    const min = -(2n ** 63n);

    for (const [ a, b, expected ] of [
        [ min, 1n, 1 ],
        [ 1n, min, 1 ],
        [ min, min, 1 ],
        [ min, 0n, 0 ],
        [ 0n, min, 0 ],
        [ 0n, 0n, 0 ],
        [ 1n, -1n, 1 ],
        [ 2n ** 32n, 1n, 1 ],
        // As a double, this is NaN.
        [ 0x7ff8000000000000n, 1n, 1 ],
    ]) {
        assert.eq(exports.all_true(a, b), expected, `all_true of ${a} and ${b}`);
    }

    const truncate = (...lanes) => exports.trunc_sat_u(...lanes).map(lane => lane >>> 0);

    assert.deepEqual(truncate(1.5, 2 ** 31, 3e9, 4.2e9), [ 1, 2147483648, 3000000000, 4200000000 ]);
    // The neighbours of 2 ** 31 and 2 ** 32.
    assert.deepEqual(truncate(2147483520, 2147483904, 4294967040, 2 ** 32),
        [ 2147483520, 2147483904, 4294967040, 4294967295 ]);
    assert.deepEqual(truncate(1e20, Infinity, -Infinity, NaN), [ 4294967295, 4294967295, 0, 0 ]);
    assert.deepEqual(truncate(-0, -0.5, -1, -3e9), [ 0, 0, 0, 0 ]);
}
