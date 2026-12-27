import assert from 'neko:assert';
import { FFI } from './helpers/ffi.js';

// Overwriting an address in a packed buffer only lets go of what that address pointed at.
// Everything that another address in the same buffer points at stays, whichever view and
// whichever struct wrote it.
const { defineStruct } = FFI;

const inner = defineStruct([ [ 'label', 'cstring' ], [ 'n', 'u32' ] ]);
const row = defineStruct([
    [ 'name', 'cstring', { optional: true } ],
    [ 'count', 'u32', { lengthOf: 'values' } ],
    [ 'values', [ 'cstring' ] ],
    [ 'nested', inner, { optional: true } ],
    [ 'pointed', inner, { asPointer: true, optional: true } ],
]);

const make = key => ({
    name: `name ${key}`,
    values: [ `first ${key}`, `second ${key}` ],
    nested: { label: `nested ${key}`, n: key },
    pointed: { label: `pointed ${key}`, n: key },
});
const expected = key => ({ count: 2, ...make(key) });

// Reuses the memory of everything that was freed.
function churn() {
    neko.engine.gc.run();

    const garbage = [];

    for (let i = 0; i < 2000; i++) {
        garbage.push(new Uint8Array(8 + i % 64).fill(0x21));
    }

    return garbage.length;
}

const lead = 8;
const buffer = new ArrayBuffer(lead + row.size * 4);
const whole = new Uint8Array(buffer, lead);
const last = new Uint8Array(buffer, lead + row.size * 3);
const read = () => row.unpackList(whole, 4);

row.packListInto([ make(0), make(1), make(2), make(3) ], whole);
churn();
assert.eq(read(), [ 0, 1, 2, 3 ].map(expected));

// One row in the middle, and one through a view of its own.
row.packListInto([ make(10) ], whole, row.size);
row.packListInto([ make(30) ], last);
churn();
assert.eq(read(), [ 0, 10, 2, 30 ].map(expected));

// Null and absent values.
const empty = { name: null, count: 0, values: [], nested: { label: null, n: 0 }, pointed: null };

row.packListInto([ { values: [] } ], whole, row.size);
churn();
assert.eq(read(), [ expected(0), empty, expected(2), expected(30) ]);

// Another struct over the same bytes. Its first address takes the place of a name, and the
// addresses that it doesn't cover are still in use.
const other = defineStruct([ [ 'text', 'cstring' ] ]);

other.packListInto([ { text: 'other' } ], whole, row.size * 2);
churn();
assert.eq(row.unpackInto(whole, {}, row.size * 2), { ...expected(2), name: 'other' });

// A pack that throws leaves the addresses that it didn't get to.
assert.throws(() => row.packListInto([ { name: 'new', values: 5 } ], whole), TypeError);
churn();
assert.eq(row.unpackInto(whole, {}), { ...expected(0), name: 'new' });
