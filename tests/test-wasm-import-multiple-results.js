// A module gets every value that an imported function with several results returns, in order
// and with the declared types, whichever way it calls the function (NJS-416).

import assert from 'neko:assert';

const types = { i32: 127, i64: 126, f32: 125, f64: 124 };

const leb = n => n < 128 ? [ n ] : [ n & 127 | 128, ...leb(n >> 7) ];
const section = (id, bytes) => [ id, ...leb(bytes.length), ...bytes ];

// (module (import "env" "get" (func $get (type $t)))
//         (func (export "run") (type $t) (call $get)))
const run = (results, value) => {
    const module = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [ 1, 96, 0, ...leb(results.length), ...results.map(type => types[type]) ]),
        2, 11, 1, 3, 101, 110, 118, 3, 103, 101, 116, 0, 0,
        3, 2, 1, 0,
        7, 7, 1, 3, 114, 117, 110, 0, 1,
        10, 6, 1, 4, 0, 16, 0, 11,
    ]));

    return new WebAssembly.Instance(module, { env: { get: () => value } }).exports.run();
};

assert.eq(run([ 'i32', 'i32' ], [ 3, 4 ]), [ 3, 4 ]);
assert.eq(run([ 'i32', 'i64' ], [ 1, 2n ** 63n - 1n ]), [ 1, 2n ** 63n - 1n ]);
assert.eq(run([ 'i64', 'i32' ], [ 3n, 4 ]), [ 3n, 4 ]);
assert.eq(run([ 'f64', 'i32' ], [ 0.1, 4 ]), [ 0.1, 4 ]);
assert.eq(run([ 'f32', 'f32' ], [ 1.5, -0.25 ]), [ 1.5, -0.25 ]);
assert.eq(run([ 'f32', 'f64', 'i64', 'i32', 'f64' ], [ 0.5, 0.1, -5n, -6, -Infinity ]),
    [ 0.5, 0.1, -5n, -6, -Infinity ]);
assert.eq(run([ 'i32', 'f32', 'f64' ], [ '0x10', 0.1, true ]), [ 16, Math.fround(0.1), 1 ], 'values are converted');

// WAMR has room for 16 values on the stack.
for (const count of [ 15, 16, 17, 32 ]) {
    const values = Array.from({ length: count }, (_, i) => i + 1);

    assert.eq(run(values.map(() => 'i32'), values), values, `${count} i32`);
    assert.eq(run(values.map(() => 'f64'), values), values, `${count} f64`);
}

// (module (import "env" "get" (func $get (result i32 ...)))
//         (func (export "difference") (result i32) (call $get) (i32.sub) ...))
{
    const count = 1000;
    const { exports } = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [ 2, 96, 0, ...leb(count), ...Array(count).fill(types.i32), 96, 0, 1, types.i32 ]),
        2, 11, 1, 3, 101, 110, 118, 3, 103, 101, 116, 0, 0,
        3, 2, 1, 1,
        7, 14, 1, 10, 100, 105, 102, 102, 101, 114, 101, 110, 99, 101, 0, 1,
        ...section(10, [ 1, ...leb(count + 3), 0, 16, 0, ...Array(count - 1).fill(107), 11 ]),
    ])), { env: { get: () => Array.from({ length: count }, (_, i) => i * i) } });

    // 0 - (1 - (4 - (9 - ...)))
    assert.eq(exports.difference(), -count * (count - 1) / 2, `${count} results`);
}

// (module
//   (type $get (func (param i64 i32) (result i32 f64 i64 f32)))
//   (import "env" "get" (func $get (type $get)))
//   (table (export "table") 1 funcref)
//   (elem (i32.const 0) $get)
//   (func (export "get") (type $get) (local.get 0) (local.get 1) (call $get))
//   (func (export "locals") (result f32 i64 f64 i32) (local i32 f64 i64 f32)
//     (call $get (i64.const 5) (i32.const 6))
//     (local.set 3) (local.set 2) (local.set 1) (local.set 0)
//     (local.get 3) (local.get 2) (local.get 1) (local.get 0))
//   (func (export "last") (result f32) (local f32)
//     (call $get (i64.const 5) (i32.const 6)) (local.set 0) (drop) (drop) (drop) (local.get 0))
//   (func (export "indirect") (result i32 i32 f64 i64 f32)
//     (i32.const 1) (call_indirect (type $get) (i64.const 5) (i32.const 6) (i32.const 0))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 29, 4, 96, 2, 126, 127, 4, 127, 124, 126, 125, 96, 0, 4, 125, 126, 124, 127, 96, 0, 1, 125, 96,
    0, 5, 127, 127, 124, 126, 125,
    2, 11, 1, 3, 101, 110, 118, 3, 103, 101, 116, 0, 0,
    3, 5, 4, 0, 1, 2, 3,
    4, 4, 1, 112, 0, 1,
    7, 42, 5, 5, 116, 97, 98, 108, 101, 1, 0, 3, 103, 101, 116, 0, 1, 6, 108, 111, 99, 97, 108, 115, 0,
    2, 4, 108, 97, 115, 116, 0, 3, 8, 105, 110, 100, 105, 114, 101, 99, 116, 0, 4,
    9, 7, 1, 0, 65, 0, 11, 1, 0,
    10, 75, 4, 8, 0, 32, 0, 32, 1, 16, 0, 11, 32, 4, 1, 127, 1, 124, 1, 126, 1, 125, 66, 5, 65, 6, 16,
    0, 33, 3, 33, 2, 33, 1, 33, 0, 32, 3, 32, 2, 32, 1, 32, 0, 11, 17, 1, 1, 125, 66, 5, 65, 6, 16, 0,
    33, 0, 26, 26, 26, 32, 0, 11, 13, 0, 65, 1, 66, 5, 65, 6, 65, 0, 17, 0, 0, 11,
]));
// (module
//   (type $get (func (param i64 i32) (result i32 f64 i64 f32)))
//   (import "env" "table" (table 1 funcref))
//   (func (export "indirect") (type $get)
//     (call_indirect (type $get) (local.get 0) (local.get 1) (i32.const 0))))
const tableModule = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 10, 1, 96, 2, 126, 127, 4, 127, 124, 126, 125,
    2, 15, 1, 3, 101, 110, 118, 5, 116, 97, 98, 108, 101, 1, 112, 0, 1,
    3, 2, 1, 0,
    7, 12, 1, 8, 105, 110, 100, 105, 114, 101, 99, 116, 0, 0,
    10, 13, 1, 11, 0, 32, 0, 32, 1, 65, 0, 17, 0, 0, 11,
]));

const instantiate = get => new WebAssembly.Instance(module, { env: { get } }).exports;
const exports = instantiate((a, b) => [ b, Number(a) / 2, a * 10n, b + 0.5 ]);

assert.eq(exports.locals(), [ 6.5, 50n, 2.5, 6 ], 'the results go to locals');
assert.eq(exports.last(), 6.5, 'the module can drop some of them');
assert.eq(exports.indirect(), [ 1, 6, 2.5, 50n, 6.5 ], 'call_indirect');
assert.eq(exports.table.get(0)(7n, 8), [ 8, 3.5, 70n, 8.5 ], 'JS calls the import itself');

{
    const other = new WebAssembly.Instance(tableModule, { env: { table: exports.table } }).exports;

    assert.eq(other.indirect(7n, 8), [ 8, 3.5, 70n, 8.5 ], 'through the table of another instance');
}

assert.eq(instantiate(exports.get).locals(), [ 6.5, 50n, 2.5, 6 ], 'the import is a function of another instance');

// The function can call the same instance before it returns.
{
    let depth = 0;
    const { locals } = instantiate(() => {
        const level = ++depth;

        return level === 4 ? [ 0, 0, 0n, 0 ] : [ level, locals()[3], BigInt(level), level ];
    });

    assert.eq(locals(), [ 1, 1n, 2, 1 ]);
    assert.eq(depth, 4);
}
