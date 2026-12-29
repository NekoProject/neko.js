// WAMR can't pass a reference to an imported JS function, or take one from it. The module
// can still be instantiated, and a call to such a function throws.

import assert from 'neko:assert';

// (module
//   (import "env" "ref" (func $param (param externref)))
//   (import "env" "ref" (func $func (param i32 funcref)))
//   (import "env" "ref" (func $result (result externref)))
//   (import "env" "ref" (func $secondFunc (export "secondFunc") (result i32 funcref)))
//   (import "env" "ref" (func $secondExtern (export "secondExtern") (result i32 externref)))
//   (import "env" "ref" (func $number (param i32) (result i32)))
//   (func (export "param") (call $param (ref.null extern)))
//   (func (export "func") (call $func (i32.const 1) (ref.null func)))
//   (func (export "result") (drop (call $result)))
//   (func (export "number") (result i32) (call $number (i32.const 1))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 36, 8, 96, 1, 111, 0, 96, 2, 127, 112, 0, 96, 0, 1, 111, 96, 0, 2, 127, 112, 96, 0, 2, 127, 111,
    96, 1, 127, 1, 127, 96, 0, 0, 96, 0, 1, 127,
    2, 61, 6, 3, 101, 110, 118, 3, 114, 101, 102, 0, 0, 3, 101, 110, 118, 3, 114, 101, 102, 0, 1, 3,
    101, 110, 118, 3, 114, 101, 102, 0, 2, 3, 101, 110, 118, 3, 114, 101, 102, 0, 3, 3, 101, 110, 118,
    3, 114, 101, 102, 0, 4, 3, 101, 110, 118, 3, 114, 101, 102, 0, 5,
    3, 5, 4, 6, 6, 6, 7,
    7, 62, 6, 10, 115, 101, 99, 111, 110, 100, 70, 117, 110, 99, 0, 3, 12, 115, 101, 99, 111, 110, 100,
    69, 120, 116, 101, 114, 110, 0, 4, 5, 112, 97, 114, 97, 109, 0, 6, 4, 102, 117, 110, 99, 0, 7, 6,
    114, 101, 115, 117, 108, 116, 0, 8, 6, 110, 117, 109, 98, 101, 114, 0, 9,
    10, 30, 4, 6, 0, 208, 111, 16, 0, 11, 8, 0, 65, 1, 208, 112, 16, 1, 11, 5, 0, 16, 2, 26, 11, 6, 0,
    65, 1, 16, 5, 11,
]));

let calls = 0;
const { exports } = new WebAssembly.Instance(module, { env: { ref: () => ++calls } });

for (const name of [ 'param', 'func', 'result', 'secondFunc', 'secondExtern' ]) {
    assert.throws(() => exports[name](), WebAssembly.RuntimeError, name);
}

assert.eq(calls, 0);
assert.eq(exports.number(), 1, 'the import of the same name without a reference works');
