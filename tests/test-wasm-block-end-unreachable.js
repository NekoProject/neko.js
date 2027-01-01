// Values that wait on the stack while a block runs keep their value when the end of the block
// cannot be reached from the instruction before it, and so does the result of the block (NJS-497).

import assert from 'neko:assert';

import data from './wasm/block-end-unreachable.wasm' with { type: 'bytes' };

const { exports } = new WebAssembly.Instance(new WebAssembly.Module(data));

assert.eq(exports.br_after_br(10), 11 - (12 + 13), 'instructions that never run');
assert.eq(exports.br_out_of_two_blocks(0), 100, 'the br with a value runs');
assert.eq(exports.br_out_of_two_blocks(10), 11 - (12 + 13), 'the br with a value does not run');
assert.eq(exports.br_in_else(0), 100, 'else runs');
assert.eq(exports.br_in_else(10), 10 - (11 + 12), 'else does not run');

assert.eq(exports.br_table(), 5 - 1, 'br_table');
assert.eq(exports.unreachable_in_else(), 5 - 1, 'unreachable');
assert.eq(exports.return_after_br_if(), 5n - 1n, 'return');
assert.eq(exports.call_after_block(), 5000000000n, 'the frame has room for the result');
