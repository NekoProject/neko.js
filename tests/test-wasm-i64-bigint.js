// An i64 is always a BigInt in JS, also if its value would fit in a Number.

import assert from 'neko:assert';

// (module
//   (import "env" "f" (func $f (param i64) (result i64)))
//   (global $mutable (export "mutable") (mut i64) (i64.const 5))
//   (global (export "constant") i64 (i64.const -7))
//   (func (export "echo") (param i64) (result i64) local.get 0)
//   (func (export "pair") (param i64) (result i64 i64) local.get 0 local.get 0)
//   (func (export "call") (param i64) (result i64) local.get 0 call $f)
//   (func (export "set") (param i64) local.get 0 global.set $mutable))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 16, 3, 96, 1, 126, 1, 126, 96, 1, 126, 2, 126, 126, 96, 1, 126, 0,
    2, 9, 1, 3, 101, 110, 118, 1, 102, 0, 0,
    3, 5, 4, 0, 1, 0, 2,
    6, 11, 2, 126, 1, 66, 5, 11, 126, 0, 66, 121, 11,
    7, 49, 6,
    7, 109, 117, 116, 97, 98, 108, 101, 3, 0,
    8, 99, 111, 110, 115, 116, 97, 110, 116, 3, 1,
    4, 101, 99, 104, 111, 0, 1,
    4, 112, 97, 105, 114, 0, 2,
    4, 99, 97, 108, 108, 0, 3,
    3, 115, 101, 116, 0, 4,
    10, 27, 4, 4, 0, 32, 0, 11, 6, 0, 32, 0, 32, 0, 11, 6, 0, 32, 0, 16, 0, 11, 6, 0, 32, 0, 36, 0, 11,
]));

let received;
const { exports } = new WebAssembly.Instance(module, {
    env: {
        f(value) {
            received = value;

            return value + 1n;
        },
    },
});

assert.is(exports.mutable.value, 5n);
assert.is(exports.constant.value, -7n);

for (const value of [
    0n, 5n, -1n,
    2n ** 31n - 1n, 2n ** 31n, -(2n ** 31n), -(2n ** 31n) - 1n,
    2n ** 40n, 2n ** 63n - 2n, -(2n ** 63n),
]) {
    assert.is(exports.echo(value), value, `result ${value}`);

    const pair = exports.pair(value);

    assert.is(pair.length, 2);
    assert.is(pair[0], value, `first of two results ${value}`);
    assert.is(pair[1], value, `second of two results ${value}`);

    assert.is(exports.call(value), value + 1n, `result ${value} + 1 of an imported function`);
    assert.is(received, value, `argument ${value} of an imported function`);

    exports.set(value);
    assert.is(exports.mutable.value, value, `global ${value} written by the module`);
    exports.mutable.value = 1n;
    exports.mutable.value = value;
    assert.is(exports.mutable.value, value, `global ${value} written by JS`);
}
