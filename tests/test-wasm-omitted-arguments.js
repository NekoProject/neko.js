// An argument that is left out is converted like `undefined`: 0 for an i32, NaN for an f32
// and an f64, and a TypeError for an i64. As in Node.js.

import assert from 'neko:assert';

// (module
//   (table (export "table") 5 funcref)
//   (func (export "i32") (param i32) (result i32) local.get 0)
//   (func (export "i64") (param i64) (result i64) local.get 0)
//   (func (export "f32") (param f32) (result f32) local.get 0)
//   (func (export "f64") (param f64) (result f64) local.get 0)
//   (func (export "last") (param i32 i64 f64) (result f64) local.get 2)
//   (elem (i32.const 0) 0 1 2 3 4))
const { table, ...functions } = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 28, 5,
    96, 1, 127, 1, 127, 96, 1, 126, 1, 126, 96, 1, 125, 1, 125, 96, 1, 124, 1, 124,
    96, 3, 127, 126, 124, 1, 124,
    3, 6, 5, 0, 1, 2, 3, 4,
    4, 4, 1, 112, 0, 5,
    7, 40, 6,
    5, 116, 97, 98, 108, 101, 1, 0,
    3, 105, 51, 50, 0, 0, 3, 105, 54, 52, 0, 1, 3, 102, 51, 50, 0, 2, 3, 102, 54, 52, 0, 3,
    4, 108, 97, 115, 116, 0, 4,
    9, 11, 1, 0, 65, 0, 11, 5, 0, 1, 2, 3, 4,
    10, 26, 5, 4, 0, 32, 0, 11, 4, 0, 32, 0, 11, 4, 0, 32, 0, 11, 4, 0, 32, 0, 11, 4, 0, 32, 2, 11,
]))).exports;

const ofTable = Object.fromEntries(Object.keys(functions).map((name, i) => [ name, table.get(i) ]));

for (const { i32, i64, f32, f64, last } of [ functions, ofTable ]) {
    assert.is(i32(), 0);
    assert.is(f32(), NaN);
    assert.is(f64(), NaN);
    assert.throws(() => i64(), TypeError);

    assert.is(last(1, 2n, 3), 3);
    assert.is(last(1, 2n), NaN);

    const converted = [];
    const first = {
        valueOf() {
            converted.push('first');

            return 1;
        },
    };

    assert.throws(() => last(first), TypeError);
    assert.deepEqual(converted, [ 'first' ], 'the arguments before it are converted');
}
