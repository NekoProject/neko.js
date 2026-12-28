// WebAssembly.validate() returns false for a buffer without bytes, such as a detached one,
// and only throws for what isn't a buffer, as in Node.js (NJS-201).

import assert from 'neko:assert';

const emptyModule = [ 0, 97, 115, 109, 1, 0, 0, 0 ];

for (const TypedArray of [ Uint8Array, Uint16Array ]) {
    const { name } = TypedArray;

    assert.eq(WebAssembly.validate(new TypedArray(0)), false, `empty ${name}`);

    const { buffer } = Uint8Array.from(emptyModule);
    const view = new TypedArray(buffer);

    structuredClone(buffer, { transfer: [ buffer ] });
    assert.eq(WebAssembly.validate(view), false, `${name} of a detached buffer`);
    assert.eq(WebAssembly.validate(buffer), false, 'detached ArrayBuffer');

    const resizable = new ArrayBuffer(8, { maxByteLength: 16 });

    new Uint8Array(resizable).set(emptyModule);

    const outOfBounds = new TypedArray(resizable, 0, 8 / TypedArray.BYTES_PER_ELEMENT);

    assert.eq(WebAssembly.validate(outOfBounds), true, `${name} of a resizable buffer`);
    resizable.resize(4);
    assert.eq(WebAssembly.validate(outOfBounds), false, `${name} that is out of bounds`);
}

assert.eq(WebAssembly.validate(new ArrayBuffer(0)), false, 'empty ArrayBuffer');

const noBuffers = {
    undefined,
    null: null,
    number: 8,
    string: '\0asm\x01\0\0\0',
    array: emptyModule,
    'array-like object': { length: 8, byteLength: 8, byteOffset: 0, buffer: new ArrayBuffer(8) },
    'object with the prototype of a typed array': Object.create(Uint8Array.prototype),
    DataView: new DataView(Uint8Array.from(emptyModule).buffer),
};

for (const [ name, value ] of Object.entries(noBuffers)) {
    assert.throws(() => WebAssembly.validate(value), TypeError, name);
    assert.throws(() => new WebAssembly.Module(value), TypeError, `Module: ${name}`);
}

assert.throws(() => WebAssembly.validate(), TypeError, 'no argument');
