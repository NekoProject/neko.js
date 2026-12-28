// A table can grow to its maximum, and to at most 10,000,000 elements: the limit of the
// WebAssembly JS API. A table that a module exports could only grow to 1024 (NJS-89).

import assert from 'neko:assert';

const { Table } = WebAssembly;
const LIMIT = 10_000_000;

{
    const t = new Table({ element: 'externref', initial: 1, maximum: 3 });

    assert.eq(t.grow(2), 1);
    assert.throws(() => t.grow(1), RangeError, 'more than the maximum');
    assert.eq(t.grow(0), 3);
    assert.eq(t.length, 3);
}

for (const properties of [ {}, { maximum: 2 ** 32 - 1 } ]) {
    const t = new Table({ element: 'externref', initial: 1, ...properties });

    assert.throws(() => t.grow(LIMIT), RangeError, 'more than the limit');
    assert.throws(() => t.grow(2 ** 32 - 1), RangeError);
    assert.eq(t.length, 1);
}

assert.throws(() => new Table({ element: 'anyfunc', initial: LIMIT + 1 }), RangeError);

// (module (table $limited (export "limited") 1 5000 funcref)
//         (table $open (export "open") 1 funcref)
//         (func (export "growLimited") (param i32) (result i32)
//             (table.grow $limited (ref.null func) (local.get 0)))
//         (func (export "growOpen") (param i32) (result i32)
//             (table.grow $open (ref.null func) (local.get 0))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 6, 1, 96, 1, 127, 1, 127,
    3, 3, 2, 0, 0,
    4, 9, 2, 112, 1, 1, 136, 39, 112, 0, 1,
    7, 43, 4, 7, 108, 105, 109, 105, 116, 101, 100, 1, 0, 4, 111, 112, 101, 110, 1, 1, 11, 103, 114,
    111, 119, 76, 105, 109, 105, 116, 101, 100, 0, 0, 8, 103, 114, 111, 119, 79, 112, 101, 110, 0, 1,
    10, 21, 2, 9, 0, 208, 112, 32, 0, 252, 15, 0, 11, 9, 0, 208, 112, 32, 0, 252, 15, 1, 11,
]));

{
    const { limited, growLimited } = new WebAssembly.Instance(module).exports;

    assert.eq(limited.grow(1999), 1, 'JS grows the table');
    assert.eq(growLimited(2000), 2000, 'the module grows it');
    assert.eq(limited.length, 4000);
    assert.throws(() => limited.grow(1001), RangeError, 'JS can only grow it to the maximum');
    assert.eq(growLimited(1001), -1, 'and so can the module');
    assert.eq(limited.length, 4000, 'the table is unchanged');
    assert.eq(growLimited(1000), 4000);
    assert.eq(growLimited(1), -1);
    assert.throws(() => limited.grow(1), RangeError);
    assert.eq(limited.length, 5000);
}

{
    const { open, growOpen } = new WebAssembly.Instance(module).exports;

    assert.eq(open.grow(99_999), 1);
    assert.eq(growOpen(100_000), 100_000);
    assert.throws(() => open.grow(LIMIT - 199_999), RangeError);
    assert.eq(growOpen(LIMIT - 199_999), -1);
    assert.eq(growOpen(-1), -1, 'a delta that is negative is a large one');
    assert.eq(open.length, 200_000);
    assert.is(open.get(199_999), null);
}
