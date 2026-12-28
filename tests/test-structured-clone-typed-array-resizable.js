import assert from 'neko:assert';

// The length of a typed array without a given length follows the size of a
// resizable buffer, and so does the length of its copy.

const options = { maxByteLength: 64 };
const resize = (buffer, size) => buffer instanceof SharedArrayBuffer ? buffer.grow(size) : buffer.resize(size);

for (const Buffer of [ ArrayBuffer, SharedArrayBuffer ]) {
    for (const TypedArray of [ Uint8Array, Float64Array ]) {
        const name = `${TypedArray.name} on ${Buffer.name}`;
        const size = TypedArray.BYTES_PER_ELEMENT;

        const tracking = structuredClone(new TypedArray(new Buffer(32, options), 8));

        assert.ok(tracking instanceof TypedArray, `${name}: type`);
        assert.eq(tracking.byteOffset, 8, `${name}: byteOffset without a length`);
        assert.eq(tracking.length, 24 / size, `${name}: length without a length`);
        resize(tracking.buffer, 64);
        assert.eq(tracking.length, 56 / size, `${name}: length follows the buffer`);

        const fixed = structuredClone(new TypedArray(new Buffer(32, options), 8, 24 / size));

        assert.eq(fixed.byteOffset, 8, `${name}: byteOffset with a length`);
        assert.eq(fixed.length, 24 / size, `${name}: length with a length`);
        resize(fixed.buffer, 64);
        assert.eq(fixed.length, 24 / size, `${name}: a given length stays`);

        const grown = new TypedArray(new Buffer(32, options), 8);

        resize(grown.buffer, 48);
        assert.eq(structuredClone(grown).length, 40 / size, `${name}: the buffer grew before the copy`);

        const atEnd = structuredClone(new TypedArray(new Buffer(32, options), 32));

        assert.eq(atEnd.length, 0, `${name}: empty at the end of the buffer`);
        resize(atEnd.buffer, 64);
        assert.eq(atEnd.length, 32 / size, `${name}: no longer empty after growing`);
    }
}

// 4 of the 12 bytes are not a whole element.
const partial = structuredClone(new Float64Array(new ArrayBuffer(12, options)));

assert.eq(partial.length, 1, 'only whole elements');
partial.buffer.resize(16);
assert.eq(partial.length, 2, 'the rest of the element arrived');
