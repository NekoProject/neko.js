import assert from 'neko:assert';

// The length of a DataView without a given length follows the size of a
// resizable buffer, and so does the length of its copy.

const options = { maxByteLength: 16 };
const resize = (buffer, size) => buffer instanceof SharedArrayBuffer ? buffer.grow(size) : buffer.resize(size);

for (const Buffer of [ ArrayBuffer, SharedArrayBuffer ]) {
    const { name } = Buffer;

    const tracking = structuredClone(new DataView(new Buffer(8, options), 2));

    assert.eq(tracking.byteOffset, 2, `${name}: byteOffset without a length`);
    assert.eq(tracking.byteLength, 6, `${name}: byteLength without a length`);
    resize(tracking.buffer, 16);
    assert.eq(tracking.byteLength, 14, `${name}: byteLength follows the buffer`);

    const fixed = structuredClone(new DataView(new Buffer(8, options), 2, 6));

    assert.eq(fixed.byteOffset, 2, `${name}: byteOffset with a length`);
    assert.eq(fixed.byteLength, 6, `${name}: byteLength with a length`);
    resize(fixed.buffer, 16);
    assert.eq(fixed.byteLength, 6, `${name}: a given byteLength stays`);

    const grown = new DataView(new Buffer(8, options), 2);

    resize(grown.buffer, 12);
    assert.eq(structuredClone(grown).byteLength, 10, `${name}: the buffer grew before the copy`);

    const atEnd = structuredClone(new DataView(new Buffer(8, options), 8));

    assert.eq(atEnd.byteLength, 0, `${name}: empty at the end of the buffer`);
    resize(atEnd.buffer, 16);
    assert.eq(atEnd.byteLength, 8, `${name}: no longer empty after growing`);
}

const shared = new DataView(new SharedArrayBuffer(8, options), 2);

structuredClone(shared).setUint8(0, 42);
assert.eq(shared.getUint8(0), 42, 'the copy shares the memory of a SharedArrayBuffer');

const { buffer } = structuredClone(new DataView(new ArrayBuffer(8, options)));

assert.eq(buffer.resizable, true, 'the copied buffer is resizable');
assert.eq(buffer.maxByteLength, 16, 'maxByteLength of the copied buffer');
