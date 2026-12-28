// JS can implement functions of WASI itself. The module then has to get those, and not the
// ones of neko:wasi, which could write to the stdout of the program (NJS-314).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const { Instance } = WebAssembly;

// (module (import "wasi_snapshot_preview1" "sched_yield" (func $yield (result i32)))
//         (import "env" "log" (func $log (param i32)))
//         (memory (export "memory") 1)
//         (func (export "run") (result i32) (call $log (i32.const 5)) (call $yield)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 1, 127, 0,
    2, 48, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 11, 115, 99, 104, 101, 100, 95, 121, 105, 101, 108, 100, 0, 0, 3, 101, 110, 118,
    3, 108, 111, 103, 0, 1,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    7, 16, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 3, 114, 117, 110, 0, 2,
    10, 10, 1, 8, 0, 65, 5, 16, 1, 16, 0, 11,
]));
// The same name twice, but only the second one has the type of the WASI function.
// (module (import "wasi_snapshot_preview1" "sched_yield" (func $other (param i32)))
//         (import "wasi_snapshot_preview1" "sched_yield" (func $yield (result i32)))
//         (memory (export "memory") 1)
//         (func (export "run") (result i32) (call $other (i32.const 6)) (call $yield)))
const twice = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 1, 127, 0, 96, 0, 1, 127,
    2, 75, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 11, 115, 99, 104, 101, 100, 95, 121, 105, 101, 108, 100, 0, 0, 22, 119, 97, 115,
    105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 11, 115,
    99, 104, 101, 100, 95, 121, 105, 101, 108, 100, 0, 1,
    3, 2, 1, 1,
    5, 3, 1, 0, 1,
    7, 16, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 3, 114, 117, 110, 0, 2,
    10, 10, 1, 8, 0, 65, 6, 16, 0, 16, 1, 11,
]));
// WAMR has a function with this name and the second type, which prints a string.
// (module (import "env" "puts" (func $other))
//         (import "env" "puts" (func $puts (param i32) (result i32)))
//         (memory (export "memory") 1)
//         (func (export "run") (result i32) (call $other) (call $puts (i32.const 0))))
const puts = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 13, 3, 96, 0, 0, 96, 1, 127, 1, 127, 96, 0, 1, 127,
    2, 23, 2, 3, 101, 110, 118, 4, 112, 117, 116, 115, 0, 0, 3, 101, 110, 118, 4, 112, 117, 116, 115, 0,
    1,
    3, 2, 1, 2,
    5, 3, 1, 0, 1,
    7, 16, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 3, 114, 117, 110, 0, 2,
    10, 10, 1, 8, 0, 16, 0, 65, 0, 16, 1, 11,
]));
// (module (import "wasi_unstable" "sched_yield" (func $unstable (result i32)))
//         (import "wasi_snapshot_preview1" "sched_yield" (func $preview1 (result i32)))
//         (memory (export "memory") 1)
//         (func (export "unstable") (result i32) (call $unstable))
//         (func (export "preview1") (result i32) (call $preview1)))
const both = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 66, 2, 13, 119, 97, 115, 105, 95, 117, 110, 115, 116, 97, 98, 108, 101, 11, 115, 99, 104, 101,
    100, 95, 121, 105, 101, 108, 100, 0, 0, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111,
    116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 11, 115, 99, 104, 101, 100, 95, 121, 105, 101, 108,
    100, 0, 0,
    3, 3, 2, 0, 0,
    5, 3, 1, 0, 1,
    7, 32, 3, 6, 109, 101, 109, 111, 114, 121, 2, 0, 8, 117, 110, 115, 116, 97, 98, 108, 101, 0, 2, 8,
    112, 114, 101, 118, 105, 101, 119, 49, 0, 3,
    10, 11, 2, 4, 0, 16, 0, 11, 4, 0, 16, 1, 11,
]));

const { wasiImport } = new WASI({ version: 'wasi_snapshot_preview1' });

// Every instance has its own functions, in whatever order they are created. Those of WASI
// return 0 here.
for (const order of [ 'wasi js', 'js wasi', 'js wasi js', 'wasi js wasi' ]) {
    const calls = [];
    const instances = order.split(' ').map((kind, i) => {
        const result = kind === 'js' ? 100 + i : 0;
        const wasi_snapshot_preview1 = kind === 'js' ? { sched_yield: () => result } : wasiImport;
        const instance = new Instance(module, { wasi_snapshot_preview1, env: { log: arg => calls.push([ i, arg ]) } });

        return { instance, result };
    });

    for (const [ i, { instance, result } ] of [ ...instances, ...instances ].entries()) {
        assert.eq(instance.exports.run(), result, `${order}: the right sched_yield()`);
        assert.eq(calls.at(-1), [ i % instances.length, 5 ], `${order}: the right log()`);
    }
}

{
    const calls = [];
    const wasi_snapshot_preview1 = {
        sched_yield(...args) {
            calls.push(args);

            return 7;
        },
    };

    assert.eq(new Instance(twice, { wasi_snapshot_preview1 }).exports.run(), 7);
    assert.eq(calls, [ [ 6 ], [] ], 'both imports call the JS function');
    assert.eq(new Instance(puts, { env: { puts: () => 8 } }).exports.run(), 8);
}

{
    // A function that replaces one of WASI
    const wasi_snapshot_preview1 = { ...wasiImport, sched_yield: () => 9 };
    const { unstable, preview1 } = new Instance(both, { wasi_unstable: wasiImport, wasi_snapshot_preview1 }).exports;

    assert.eq(unstable(), 0);
    assert.eq(preview1(), 9);
}
