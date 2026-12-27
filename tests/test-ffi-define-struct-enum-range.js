import assert from 'neko:assert';
import { FFI } from './helpers/ffi.js';

// An enum can only have values that its type can hold. Any other would turn into a
// different number in the struct, and maybe into another member.
const { defineEnum, defineStruct } = FFI;
const ranges = {
    u8: [ 0, 0xff ], i8: [ -0x80, 0x7f ],
    u16: [ 0, 0xffff ], i16: [ -0x8000, 0x7fff ],
    u32: [ 0, 0xffffffff ], i32: [ -0x80000000, 0x7fffffff ],
    uchar: [ 0, 0xff ], schar: [ -0x80, 0x7f ], uint: [ 0, 0xffffffff ],
};

function roundTrip(members, type) {
    const struct = defineStruct([ [ 'state', defineEnum(members, type) ] ]);

    for (const state of Object.keys(members)) {
        assert.eq(struct.unpack(struct.pack({ state })), { state }, `${type} ${state}`);
    }
}

for (const [ type, [ min, max ] ] of Object.entries(ranges)) {
    roundTrip({ min, max }, type);

    assert.throws(() => defineEnum({ ok: 0, high: max + 1 }, type),
        { name: 'RangeError', message: new RegExp(`'high'.* ${max + 1} is more than ${max}\\.`) }, type);
    assert.throws(() => defineEnum({ ok: 0, low: min - 1 }, type),
        { name: 'RangeError', message: new RegExp(`'low'.* ${min - 1} is less than ${min}\\.`) }, type);
}

// Every safe integer fits in 64 bits, except for the sign.
roundTrip({ min: Number.MIN_SAFE_INTEGER, max: Number.MAX_SAFE_INTEGER }, 'i64');
roundTrip({ min: 0, max: Number.MAX_SAFE_INTEGER }, 'u64');
assert.throws(() => defineEnum({ low: -1 }, 'u64'), RangeError);

// A flag in the highest bit doesn't fit the default, which is int.
assert.throws(() => defineEnum({ NONE: 0, HIGH: 0x80000000 }), /'HIGH'.*second argument of defineEnum/);
roundTrip({ NONE: 0, HIGH: 0x80000000 }, 'u32');

// Several names for one value are fine, at the limit as well.
const alias = defineEnum({ LAST: 0xff, MAX: 0xff }, 'u8');

assert.eq(alias.members.LAST, alias.members.MAX);
