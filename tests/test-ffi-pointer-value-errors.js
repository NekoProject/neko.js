import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A value that is no pointer is an error wherever a pointer is stored, not a null pointer.
const { ArrayType, JSCallback, StructType, bufferToPointer, types } = FFI;
const struct = new StructType([ [ 'p', types.pointer ] ], 'struct');
const array = new ArrayType(types.pointer, 1, 'void*[1]');
const bytes = new Uint8Array([ 1, 2, 3 ]);

for (const value of [ 5, 'text', {}, true, 1n, bytes ]) {
    assert.throws(() => types.pointer.toBuffer(value), /expected a native pointer or null/);
    assert.throws(() => struct.toBuffer({ p: value }), /expected a native pointer or null/);
    assert.throws(() => array.toBuffer([ value ]), /expected a native pointer or null/);
}

const pointer = bufferToPointer(bytes);

assert.ok(struct.fromBuffer(struct.toBuffer({ p: pointer })).p.equals(pointer));
assert.eq(struct.fromBuffer(struct.toBuffer({ p: null })), { p: null });
assert.eq(struct.fromBuffer(struct.toBuffer({ p: undefined })), { p: null });

// The same for the result of a callback. A function that returns nothing returns NULL.
const { symbols, close } = FFI.dlopen(sopath, {
    call_string_callback: { args: [ types.jscallback() ], returns: 'int' },
});

assert.throws(() => symbols.call_string_callback(new JSCallback(types.pointer, [], () => 5)), TypeError);
assert.eq(symbols.call_string_callback(new JSCallback(types.pointer, [], () => {})), -1);

close();
