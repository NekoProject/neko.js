// A v128 keeps all 128 bits as a parameter of a block, and as one of several results of a block
// or a function (NJS-558).

import assert from 'neko:assert';

import data from './wasm/v128-copy.wasm' with { type: 'bytes' };

// WAMR has no SIMD on Windows.
if (navigator.userAgentData.platform !== 'Windows') {
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(data));

    assert.deepEqual(exports.block_param(), [ 5n, 6n ], 'parameter of a block');
    assert.deepEqual(exports.if_param(1), [ 5n, 6n ], 'parameter of an if');
    assert.deepEqual(exports.if_param(0), [ 15n, 26n ], 'parameter of an else');
    assert.deepEqual(exports.loop_param(3), [ 35n, 66n ], 'parameter of a loop');
    assert.deepEqual(exports.loop_params(3), [ 8n, 80n ], 'two parameters of a loop');

    assert.deepEqual(exports.block_results(0), [ 70, 50n, 60n ], 'end of a block');
    assert.deepEqual(exports.block_results(1), [ 7, 5n, 6n ], 'br_if');
    assert.deepEqual(exports.if_results(1), [ 7, 5n, 6n ], 'end of an if');
    assert.deepEqual(exports.if_results(0), [ 70, 50n, 60n ], 'end of an else');
    assert.deepEqual(exports.br(), [ 7, 5n, 6n ], 'br');
    assert.deepEqual(exports.br_table(0), [ 7, 15n, 26n ], 'br_table to the inner block');
    assert.deepEqual(exports.br_table(1), [ 7, 5n, 6n ], 'br_table to the outer block');

    assert.deepEqual(exports.call(), [ 7, 5n, 6n ], 'results of a function');
    assert.deepEqual(exports.five_results(), [ 12496n, 24992n ], 'five results of a function');
}
