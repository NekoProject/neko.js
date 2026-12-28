// WebAssembly.validate() takes the bytes of an ArrayBuffer and of every typed array,
// not only of a Uint8Array (NJS-201).

import assert from 'neko:assert';

const emptyModule = [ 0, 97, 115, 109, 1, 0, 0, 0 ];
const typedArrays = [
    Int8Array,
    Uint8Array,
    Uint8ClampedArray,
    Int16Array,
    Uint16Array,
    Float16Array,
    Int32Array,
    Uint32Array,
    Float32Array,
    Float64Array,
    BigInt64Array,
    BigUint64Array,
];

const { buffer } = Uint8Array.from(emptyModule);

assert.eq(WebAssembly.validate(buffer), true, 'ArrayBuffer');
assert.eq(WebAssembly.validate(buffer.slice(0, 7)), false, 'ArrayBuffer without the last byte');

// The module lies between bytes that aren't part of one.
const padding = Array(8).fill(255);
const padded = Uint8Array.from([ ...padding, ...emptyModule, ...padding ]).buffer;

assert.eq(WebAssembly.validate(padded), false, 'ArrayBuffer with other bytes around the module');

for (const TypedArray of typedArrays) {
    const { name, BYTES_PER_ELEMENT } = TypedArray;
    const length = 8 / BYTES_PER_ELEMENT;

    assert.eq(WebAssembly.validate(new TypedArray(buffer)), true, `${name} of the whole buffer`);
    assert.eq(WebAssembly.validate(new TypedArray(padded, 8, length)), true, `${name} of the module`);
    assert.eq(WebAssembly.validate(new TypedArray(padded, 0, length)), false, `${name} of the bytes before it`);
    assert.eq(WebAssembly.validate(new TypedArray(padded, 8)), false, `${name} of the module and what follows`);
}

assert.eq(WebAssembly.validate(new Uint8Array(padded, 7, 9)), false, 'starts one byte early');
