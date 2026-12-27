import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// The length of an array is part of the layout, so it is either read the way C reads it
// or refused.
const { sint } = FFI.types;
const sizeWith = length => {
    const { types, close } = FFI.dlopenCProto(sopath, `struct s { int m[${length}]; };`);

    close();

    return types.get('struct s').size / sint.size;
};

assert.eq(sizeWith('10'), 10);
assert.eq(sizeWith('0x10'), 16);
assert.eq(sizeWith('010'), 8);
assert.eq(sizeWith('4u'), 4);
assert.eq(sizeWith(' 3 '), 3);

for (const length of [ '2*3', 'COUNT', '0', '-1', '1.5', 'sizeof(int)', '08' ]) {
    assert.throws(() => sizeWith(length), /The length of the array 'm'/, length);
}

// A typedef can stand for an array.
const { types, close } = FFI.dlopenCProto(sopath, `
    typedef char name_t[16];
    struct named { int id; name_t name; };
`);

assert.eq(types.get('name_t').size, 16);
assert.eq(types.get('struct named').size, 20);

close();
