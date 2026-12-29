import assert from 'neko:assert';
import bytes from './wasm/answer.wasm' with { type: 'bytes' };

// The format for code can't hold a WebAssembly.Module. It used to write an empty object.
assert.throws(() => neko.engine.serialize({ module: new WebAssembly.Module(bytes) }), TypeError);
