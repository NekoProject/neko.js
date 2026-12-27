import assert from 'neko:assert';
import { FFI } from './helpers/ffi.js';

// A length field only holds so much. More elements than that are refused, since a count
// that wraps around describes other data than what was packed.
const { allocStruct, defineStruct } = FFI;
const limits = {
    u8: 0xff, i8: 0x7f, u16: 0xffff, i16: 0x7fff, u32: 0xffffffff, i32: 0x7fffffff,
    uchar: 0xff, schar: 0x7f, ushort: 0xffff, sshort: 0x7fff, uint: 0xffffffff, sint: 0x7fffffff,
};
const refused = (fn, count, type) =>
    assert.throws(fn, { name: 'RangeError', message: new RegExp(`'data': a length of ${count} .* 'length'`) }, type);

for (const [ type, max ] of Object.entries(limits)) {
    const list = defineStruct([ [ 'data', [ 'u8' ] ], [ 'length', type, { lengthOf: 'data' } ] ]);
    const text = defineStruct([ [ 'length', type, { lengthOf: 'data' } ], [ 'data', 'cstring' ] ]);

    // Checked before anything is allocated, so that this is fine for 32 bits as well.
    refused(() => list.pack({ data: { length: max + 1 } }), max + 1, type);
    refused(() => allocStruct(list, { lengths: { data: max + 1 } }), max + 1, type);
    refused(() => allocStruct(text, { lengths: { data: max + 1 } }), max + 1, type);

    if (max > 0xffff) {
        continue;
    }

    const data = new Uint8Array(max).fill(7);

    assert.eq(list.unpack(list.pack({ data })), { data: [ ...data ], length: max });
    assert.eq(text.unpack(text.pack({ data: 'a'.repeat(max) })), { data: 'a'.repeat(max), length: max });
    refused(() => text.pack({ data: 'a'.repeat(max + 1) }), max + 1, type);

    const { bytes, arrays } = allocStruct(list, { lengths: { data: max } });

    assert.eq(arrays.data.length, max);
    assert.eq(list.unpack(bytes).length, max);
}

// A string counts in bytes of UTF-8.
const text = defineStruct([ [ 'data', 'cstring' ], [ 'length', 'u8', { lengthOf: 'data' } ] ]);

assert.eq(text.unpack(text.pack({ data: 'é'.repeat(127) })).length, 254);
refused(() => text.pack({ data: 'é'.repeat(128) }), 256);

// The bytes that were there before are not touched.
const packed = text.pack({ data: 'before' });

refused(() => text.packListInto([ { data: 'a'.repeat(256) } ], packed), 256);
assert.eq(text.unpack(packed), { data: 'before', length: 6 });

// 64 bits hold any length.
for (const type of [ 'u64', 'i64', 'size_t', 'ssize_t' ]) {
    const wide = defineStruct([ [ 'data', [ 'u8' ] ], [ 'length', type, { lengthOf: 'data' } ] ]);

    assert.eq(Number(wide.unpack(wide.pack({ data: new Uint8Array(300) })).length), 300);
}
