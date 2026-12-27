import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// `null` is a null pointer for a `char *` too, in both directions, and so is `undefined`
// for an argument. A native pointer is passed as it is.
const { bufferToPointer, dlopen, stringToBuffer, types, JSCallback, Pointer } = FFI;

// The second one has a type that makes dlopen() take the slow path.
const { symbols, close } = dlopen(sopath, {
    string_length: { args: [ 'string' ], returns: 'int' },
    string_length_if: { args: [ 'string', 'bool_u32' ], returns: 'int' },
    first_byte: { args: [ 'ptr', 'bool_u32' ], returns: 'int' },
});
const text = stringToBuffer('kept\0');

for (const length of [ symbols.string_length, value => symbols.string_length_if(value, true) ]) {
    assert.eq(length('text'), 4);
    assert.eq(length(''), 0);
    assert.eq(length(null), -1);
    assert.eq(length(undefined), -1);
    assert.eq(length(bufferToPointer(text)), 4);
    // Everything else is converted to a string, as before.
    assert.eq(length(12345), 5);
}

// A pointer argument takes the same values on both paths.
assert.eq(symbols.first_byte(new Uint8Array([ 42 ]), true), 42);
assert.eq(symbols.first_byte(bufferToPointer(text), true), 'k'.charCodeAt(0));
assert.eq(symbols.first_byte(null, true), -1);
assert.eq(symbols.first_byte(undefined, true), -1);
assert.throws(() => symbols.first_byte(5, true), TypeError);
assert.throws(() => symbols.first_byte({}, true), TypeError);

// Results, parameters of a callback, and strings behind a pointer.
assert.eq(types.string.fromBuffer(types.string.toBuffer(null)), null);
assert.eq(Pointer.createRef(types.string, 'text').deref(), 'text');
assert.eq(Pointer.createRef(types.string, null).deref(), null);

close();

const seen = [];
const callback = new JSCallback(types.sint, [ types.string ], value => {
    seen.push(value);

    return 0;
});
const lib = dlopen(sopath, {
    // Passes its second argument on to the callback.
    call_with_pointer: { args: [ types.jscallback(), 'ptr' ], returns: 'int' },
});

lib.symbols.call_with_pointer(callback, null);
lib.symbols.call_with_pointer(callback, text);
assert.eq(seen, [ null, 'kept' ]);

lib.close();
