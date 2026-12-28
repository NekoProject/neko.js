// A typed array without a given length follows the size of a resizable buffer, and
// WebAssembly.validate() reads as many bytes as it has now (NJS-201).

import assert from 'neko:assert';

const emptyModule = [ 0, 97, 115, 109, 1, 0, 0, 0 ];

function resizedView(TypedArray, { offset = 0, from, to }) {
    const buffer = new ArrayBuffer(from, { maxByteLength: 64 });
    const view = new TypedArray(buffer, offset);

    buffer.resize(to);
    new Uint8Array(buffer).set(emptyModule, offset);

    return view;
}

for (const TypedArray of [ Uint8Array, Uint16Array ]) {
    const isValid = sizes => WebAssembly.validate(resizedView(TypedArray, sizes));
    const { name } = TypedArray;

    assert.eq(isValid({ from: 4, to: 8 }), true, `${name}: grown to the size of the module`);
    assert.eq(isValid({ from: 16, to: 8 }), true, `${name}: shrunk to the size of the module`);
    assert.eq(isValid({ from: 12, to: 16, offset: 8 }), true, `${name}: grown, with an offset`);
    assert.eq(isValid({ from: 8, to: 16 }), false, `${name}: zeros follow the module`);
}

// A Uint16Array leaves out the last byte of an odd number.
assert.eq(WebAssembly.validate(resizedView(Uint16Array, { from: 16, to: 9 })), true, 'odd size');
assert.eq(WebAssembly.validate(resizedView(Uint8Array, { from: 16, to: 9 })), false, 'odd size, all bytes');
