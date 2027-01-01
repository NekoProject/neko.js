// JS calls a WASI function while the instance that it uses has called on to another one, which waits
// for JS. Each call still gets its own memory and options (NJS-506).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const { Instance, Module, Table } = WebAssembly;

// (module (import "wasi_snapshot_preview1" "args_sizes_get" (func (param i32 i32) (result i32)))
//         (import "env" "table" (table 1 funcref))
//         (memory (export "memory") 1)
//         (func (export "run") (result i32) (call_indirect (result i32) (i32.const 0))))
const caller = new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 2, 127, 127, 1, 127, 96, 0, 1, 127,
    2, 55, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 14, 97, 114, 103, 115, 95, 115, 105, 122, 101, 115, 95, 103, 101, 116, 0, 0, 3,
    101, 110, 118, 5, 116, 97, 98, 108, 101, 1, 112, 0, 1,
    3, 2, 1, 1,
    5, 3, 1, 0, 1,
    7, 16, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 3, 114, 117, 110, 0, 1,
    10, 9, 1, 7, 0, 65, 0, 17, 1, 0, 11,
]));
// (module (import "wasi_snapshot_preview1" "args_sizes_get" (func $sizes (param i32 i32) (result i32)))
//         (import "env" "callback" (func $callback (result i32)))
//         (memory (export "memory") 1)
//         (func (export "run") (result i32)
//             (drop (call $callback)) (call $sizes (i32.const 16) (i32.const 20))))
const callee = new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 2, 127, 127, 1, 127, 96, 0, 1, 127,
    2, 56, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 14, 97, 114, 103, 115, 95, 115, 105, 122, 101, 115, 95, 103, 101, 116, 0, 0, 3,
    101, 110, 118, 8, 99, 97, 108, 108, 98, 97, 99, 107, 0, 1,
    3, 2, 1, 1,
    5, 3, 1, 0, 1,
    7, 16, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 3, 114, 117, 110, 0, 2,
    10, 13, 1, 11, 0, 16, 1, 26, 65, 16, 65, 20, 16, 0, 11,
]));

const newWasi = args => new WASI({ version: 'wasi_snapshot_preview1', args });
const counts = ({ exports }) => [ 8, 16 ].map(address => new Uint32Array(exports.memory.buffer, address, 1)[0]);

const wasi = newWasi([ 'a', 'b' ]);
const calleeWasi = newWasi([ 'a', 'b', 'c' ]);
const table = new Table({ element: 'anyfunc', initial: 1 });
const results = [];

const callerInstance = new Instance(caller, { ...wasi.getImportObject(), env: { table } });
const calleeInstance = new Instance(callee, {
    ...calleeWasi.getImportObject(),
    env: { callback: () => results.push(wasi.wasiImport.args_sizes_get(8, 12)) },
});

wasi.initialize(callerInstance);
table.set(0, calleeInstance.exports.run);

assert.eq(callerInstance.exports.run(), 0);
assert.eq(results, [ 0 ]);
assert.eq(counts(callerInstance), [ 2, 0 ], 'the call from JS');
assert.eq(counts(calleeInstance), [ 0, 3 ], 'the call from the module after it');
