// A module that declares a WASI function with another type can be instantiated, as in Node.js,
// but does not get the function (NJS-431).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const { Instance, RuntimeError } = WebAssembly;

// (module (import "wasi_snapshot_preview1" "sched_yield" (func $param (param i32) (result i32)))
//         (import "wasi_snapshot_preview1" "sched_yield" (func $noResult))
//         (import "wasi_snapshot_preview1" "sched_yield" (func $results (result i32 i32)))
//         (import "wasi_snapshot_preview1" "sched_yield" (func $right (result i32)))
//         (memory (export "memory") 1)
//         (func (export "param") (result i32) (call $param (i32.const 1)))
//         (func (export "noResult") (call $noResult))
//         (func (export "results") (result i32 i32) (call $results))
//         (func (export "right") (result i32) (call $right)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 18, 4, 96, 1, 127, 1, 127, 96, 0, 0, 96, 0, 2, 127, 127, 96, 0, 1, 127,
    2, 149, 1, 4, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101,
    118, 105, 101, 119, 49, 11, 115, 99, 104, 101, 100, 95, 121, 105, 101, 108, 100, 0, 0, 22, 119, 97,
    115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 11,
    115, 99, 104, 101, 100, 95, 121, 105, 101, 108, 100, 0, 1, 22, 119, 97, 115, 105, 95, 115, 110, 97,
    112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 11, 115, 99, 104, 101, 100, 95,
    121, 105, 101, 108, 100, 0, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95,
    112, 114, 101, 118, 105, 101, 119, 49, 11, 115, 99, 104, 101, 100, 95, 121, 105, 101, 108, 100, 0,
    3,
    3, 5, 4, 3, 1, 2, 3,
    5, 3, 1, 0, 1,
    7, 47, 5, 6, 109, 101, 109, 111, 114, 121, 2, 0, 5, 112, 97, 114, 97, 109, 0, 4, 8, 110, 111, 82,
    101, 115, 117, 108, 116, 0, 5, 7, 114, 101, 115, 117, 108, 116, 115, 0, 6, 5, 114, 105, 103, 104,
    116, 0, 7,
    10, 23, 4, 6, 0, 65, 1, 16, 0, 11, 4, 0, 16, 1, 11, 4, 0, 16, 2, 11, 4, 0, 16, 3, 11,
]));

const wasi = new WASI({ version: 'wasi_snapshot_preview1' });
const { param, noResult, results, right } = new Instance(module, wasi.getImportObject()).exports;

for (const fn of [ param, noResult, results ]) {
    assert.throws(fn, RuntimeError);
    assert.eq(right(), 0, 'the instance still works');
}
