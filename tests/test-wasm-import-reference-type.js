// An imported JS function can have externref and funcref among its parameters and results, in any
// position and next to numbers.

import assert from 'neko:assert';

// (module (type $mixed
//             (func (param i32 externref f64 funcref i64) (result funcref i64 externref f32 externref)))
//         (type $many
//             (func (param i32 externref funcref f64 externref i64 funcref f32 externref i32
//                          i32 externref funcref f64 externref i64 funcref f32 externref i32
//                          i32 externref funcref f64 externref i64 funcref f32 externref i32
//                          i32 externref funcref f64 externref i64 funcref f32 externref i32)
//                   (result i32 externref f32 funcref i64 externref f64 funcref externref i32
//                           i32 externref f32 funcref i64 externref f64 funcref externref i32
//                           i32 externref f32 funcref i64 externref f64 funcref externref i32
//                           i32 externref f32 funcref i64 externref f64 funcref externref i32)))
//         (import "env" "mixed" (func $mixed (type $mixed)))
//         (import "env" "many" (func $many (type $many)))
//         (import "env" "pair" (func $pair (result i32 funcref)))
//         (import "env" "ordered" (func $ordered (result i32 funcref i32)))
//         (table 2 funcref)
//         (elem (i32.const 0) func $mixed $many)
//         (export "mixedAgain" (func $mixed))
//         (export "manyAgain" (func $many))
//         (func (export "f"))
//         (func (export "mixed") (type $mixed)
//             (call $mixed
//                 (local.get 0) (local.get 1) (local.get 2) (local.get 3) (local.get 4)))
//         (func (export "mixedIndirect") (type $mixed)
//             (call_indirect (type $mixed)
//                 (local.get 0) (local.get 1) (local.get 2) (local.get 3) (local.get 4)
//                 (i32.const 0)))
//         (func (export "many") (type $many)
//             (call $many
//                 (local.get 0) (local.get 1) (local.get 2) (local.get 3) (local.get 4)
//                 (local.get 5) (local.get 6) (local.get 7) (local.get 8) (local.get 9)
//                 (local.get 10) (local.get 11) (local.get 12) (local.get 13) (local.get 14)
//                 (local.get 15) (local.get 16) (local.get 17) (local.get 18) (local.get 19)
//                 (local.get 20) (local.get 21) (local.get 22) (local.get 23) (local.get 24)
//                 (local.get 25) (local.get 26) (local.get 27) (local.get 28) (local.get 29)
//                 (local.get 30) (local.get 31) (local.get 32) (local.get 33) (local.get 34)
//                 (local.get 35) (local.get 36) (local.get 37) (local.get 38) (local.get 39)))
//         (func (export "manyIndirect") (type $many)
//             (call_indirect (type $many)
//                 (local.get 0) (local.get 1) (local.get 2) (local.get 3) (local.get 4)
//                 (local.get 5) (local.get 6) (local.get 7) (local.get 8) (local.get 9)
//                 (local.get 10) (local.get 11) (local.get 12) (local.get 13) (local.get 14)
//                 (local.get 15) (local.get 16) (local.get 17) (local.get 18) (local.get 19)
//                 (local.get 20) (local.get 21) (local.get 22) (local.get 23) (local.get 24)
//                 (local.get 25) (local.get 26) (local.get 27) (local.get 28) (local.get 29)
//                 (local.get 30) (local.get 31) (local.get 32) (local.get 33) (local.get 34)
//                 (local.get 35) (local.get 36) (local.get 37) (local.get 38) (local.get 39)
//                 (i32.const 1)))
//         (func (export "pair") (result i32 funcref) (call $pair))
//         (func (export "ordered") (result i32 funcref i32) (call $ordered)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 111, 5, 96, 5, 127, 111, 124, 112, 126, 5, 112, 126, 111, 125, 111, 96, 40, 127, 111, 112, 124,
    111, 126, 112, 125, 111, 127, 127, 111, 112, 124, 111, 126, 112, 125, 111, 127, 127, 111, 112, 124,
    111, 126, 112, 125, 111, 127, 127, 111, 112, 124, 111, 126, 112, 125, 111, 127, 40, 127, 111, 125,
    112, 126, 111, 124, 112, 111, 127, 127, 111, 125, 112, 126, 111, 124, 112, 111, 127, 127, 111, 125,
    112, 126, 111, 124, 112, 111, 127, 127, 111, 125, 112, 126, 111, 124, 112, 111, 127, 96, 0, 2, 127,
    112, 96, 0, 3, 127, 112, 127, 96, 0, 0,
    2, 49, 4, 3, 101, 110, 118, 5, 109, 105, 120, 101, 100, 0, 0, 3, 101, 110, 118, 4, 109, 97, 110,
    121, 0, 1, 3, 101, 110, 118, 4, 112, 97, 105, 114, 0, 2, 3, 101, 110, 118, 7, 111, 114, 100, 101,
    114, 101, 100, 0, 3,
    3, 8, 7, 4, 0, 0, 1, 1, 2, 3,
    4, 4, 1, 112, 0, 2,
    7, 93, 9, 1, 102, 0, 4, 5, 109, 105, 120, 101, 100, 0, 5, 13, 109, 105, 120, 101, 100, 73, 110, 100,
    105, 114, 101, 99, 116, 0, 6, 4, 109, 97, 110, 121, 0, 7, 12, 109, 97, 110, 121, 73, 110, 100, 105,
    114, 101, 99, 116, 0, 8, 4, 112, 97, 105, 114, 0, 9, 7, 111, 114, 100, 101, 114, 101, 100, 0, 10,
    10, 109, 105, 120, 101, 100, 65, 103, 97, 105, 110, 0, 0, 9, 109, 97, 110, 121, 65, 103, 97, 105,
    110, 0, 1,
    9, 8, 1, 0, 65, 0, 11, 2, 0, 1,
    10, 220, 1, 7, 2, 0, 11, 14, 0, 32, 0, 32, 1, 32, 2, 32, 3, 32, 4, 16, 0, 11, 17, 0, 32, 0, 32, 1,
    32, 2, 32, 3, 32, 4, 65, 0, 17, 0, 0, 11, 84, 0, 32, 0, 32, 1, 32, 2, 32, 3, 32, 4, 32, 5, 32, 6,
    32, 7, 32, 8, 32, 9, 32, 10, 32, 11, 32, 12, 32, 13, 32, 14, 32, 15, 32, 16, 32, 17, 32, 18, 32, 19,
    32, 20, 32, 21, 32, 22, 32, 23, 32, 24, 32, 25, 32, 26, 32, 27, 32, 28, 32, 29, 32, 30, 32, 31, 32,
    32, 32, 33, 32, 34, 32, 35, 32, 36, 32, 37, 32, 38, 32, 39, 16, 1, 11, 87, 0, 32, 0, 32, 1, 32, 2,
    32, 3, 32, 4, 32, 5, 32, 6, 32, 7, 32, 8, 32, 9, 32, 10, 32, 11, 32, 12, 32, 13, 32, 14, 32, 15, 32,
    16, 32, 17, 32, 18, 32, 19, 32, 20, 32, 21, 32, 22, 32, 23, 32, 24, 32, 25, 32, 26, 32, 27, 32, 28,
    32, 29, 32, 30, 32, 31, 32, 32, 32, 33, 32, 34, 32, 35, 32, 36, 32, 37, 32, 38, 32, 39, 65, 1, 17,
    1, 0, 11, 4, 0, 16, 2, 11, 4, 0, 16, 3, 11,
]));
const returned = {};
let taken;
const js = name => (...args) => {
    taken = args;

    return returned[name];
};
const { exports } = new WebAssembly.Instance(module, {
    env: { mixed: js('mixed'), many: js('many'), pair: js('pair'), ordered: js('ordered') },
});
const { f } = exports;

function assertValues(actual, expected, what) {
    assert.eq(actual.length, expected.length, `number of ${what}`);

    for (const [ i, value ] of expected.entries()) {
        assert.is(actual[i], value, `value ${i} of ${what}`);
    }
}

// Called by the module, called by the module through its table, and called by JS.
function check(name, args, results) {
    returned[name] = results;

    for (const suffix of [ '', 'Indirect', 'Again' ]) {
        const actual = exports[name + suffix](...args);

        assertValues(taken, args, `the arguments of ${name}${suffix}()`);
        assertValues(actual, results, `the results of ${name}${suffix}()`);
    }
}

check('mixed', [ 1, { a: 1 }, 0.1, f, 2n ** 40n ], [ f, -(2n ** 40n), { b: 1 }, 0.5, 'text' ]);
check('mixed', [ -1, null, -0, null, -1n ], [ null, 0n, null, NaN, undefined ]);
check('mixed', [ 0, undefined, NaN, null, 0n ], [ f, 1n, undefined, -0, null ]);

const tens = [ 0, 10, 20, 30 ];

check('many',
    tens.flatMap(n => [ n, { n }, f, n + 0.1, [ n ], 2n ** 40n + BigInt(n), null, n + 0.5, `${n}`, -n | 0 ]),
    tens.flatMap(n => [ -n | 0, `${n}`, n + 0.5, null, 2n ** 41n + BigInt(n), [ n ], n + 0.1, f, { n }, n ]));

for (const fn of [ null, f ]) {
    returned.pair = [ 1, fn ];
    assertValues(exports.pair(), [ 1, fn ], 'the results of pair()');
}

// The results are converted from left to right, after all of them have been read.
let log;
const logged = (name, value) => ({
    valueOf() {
        log.push(name);

        return value;
    },
});

function* generate(fn) {
    log.push('start');
    yield logged('first', 1);
    yield fn;
    yield logged('last', 2);
    log.push('end');
}

log = [];
returned.ordered = generate(f);
assertValues(exports.ordered(), [ 1, f, 2 ], 'the results of ordered()');
assert.eq(log, [ 'start', 'end', 'first', 'last' ]);

for (const invalid of [ undefined, () => {}, 0 ]) {
    log = [];
    returned.ordered = generate(invalid);
    assert.throws(() => exports.ordered(), TypeError, 'the second result must be a funcref');
    assert.eq(log, [ 'start', 'end', 'first' ], 'nothing is converted after a wrong funcref');
}
