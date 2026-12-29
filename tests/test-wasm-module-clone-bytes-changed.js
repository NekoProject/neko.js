import assert from 'neko:assert';
import bytes from './wasm/answer.wasm' with { type: 'bytes' };

// The copy doesn't need the bytes or the module that the program had.

const own = bytes.slice();
let module = new WebAssembly.Module(own);

own.fill(0);

const copy = structuredClone(module);

module = null;
neko.engine.gc.run();
assert.is(new WebAssembly.Instance(copy).exports.answer(), 42);
