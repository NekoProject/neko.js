// A select with the type v128 written out picks one of its operands, like one without a type
// (NJS-559).

import assert from 'neko:assert';

import data from './wasm/select-v128.wasm' with { type: 'bytes' };

// WAMR has no SIMD on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(data));

    for (const name of [ 'constants', 'locals', 'computed', 'without_type' ]) {
        assert.deepEqual(exports[name](1), [ 5n, 6n ], `${name}: first operand`);
        assert.deepEqual(exports[name](0), [ 7n, 8n ], `${name}: second operand`);
    }

    assert.deepEqual(exports.nested(1, 1), [ 1n, 2n ], 'first operand of the first select');
    assert.deepEqual(exports.nested(1, 0), [ 3n, 4n ], 'second operand of the first select');
    assert.deepEqual(exports.nested(0, 1), [ 5n, 6n ], 'first operand of the second select');
    assert.deepEqual(exports.nested(0, 0), [ 7n, 8n ], 'second operand of the second select');

    assert.deepEqual(exports.neighbours(1), [ 101n, 5n, 6n, 201n ], 'values around the first operand');
    assert.deepEqual(exports.neighbours(0), [ 100n, 7n, 8n, 200n ], 'values around the second operand');

    assert.deepEqual(exports.never_runs(), [ 5n, 6n ], 'select after a br');
}
