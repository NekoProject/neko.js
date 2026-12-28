// An instance has the options of the WASI object that its functions come from, whatever
// another instance of the same module or another WASI object has (NJS-314).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "args_sizes_get" (func $args (param i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "environ_sizes_get" (func $env (param i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "fd_prestat_get" (func $prestat (param i32 i32) (result i32)))
//         (memory (export "memory") 1)
//         (func (export "args") (result i32)
//             (drop (call $args (i32.const 0) (i32.const 4))) (i32.load8_u (i32.const 0)))
//         (func (export "env") (result i32)
//             (drop (call $env (i32.const 0) (i32.const 4))) (i32.load8_u (i32.const 0)))
//         (func (export "prestat") (result i32) (call $prestat (i32.const 3) (i32.const 8))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 2, 127, 127, 1, 127, 96, 0, 1, 127,
    2, 124, 3, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 14, 97, 114, 103, 115, 95, 115, 105, 122, 101, 115, 95, 103, 101, 116, 0, 0, 22,
    119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119,
    49, 17, 101, 110, 118, 105, 114, 111, 110, 95, 115, 105, 122, 101, 115, 95, 103, 101, 116, 0, 0, 22,
    119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119,
    49, 14, 102, 100, 95, 112, 114, 101, 115, 116, 97, 116, 95, 103, 101, 116, 0, 0,
    3, 4, 3, 1, 1, 1,
    5, 3, 1, 0, 1,
    7, 33, 4, 6, 109, 101, 109, 111, 114, 121, 2, 0, 4, 97, 114, 103, 115, 0, 3, 3, 101, 110, 118, 0, 4,
    7, 112, 114, 101, 115, 116, 97, 116, 0, 5,
    10, 40, 3, 14, 0, 65, 0, 65, 4, 16, 0, 26, 65, 0, 45, 0, 0, 11, 14, 0, 65, 0, 65, 4, 16, 1, 26, 65,
    0, 45, 0, 0, 11, 8, 0, 65, 3, 65, 8, 16, 2, 11,
]));

const version = 'wasi_snapshot_preview1';
const EBADF = 8;
const full = new WASI({ version, args: [ 'a', 'b', 'c' ], env: { A: '1', B: '2' }, preopens: { '/': import.meta.dirname } });
const empty = new WASI({ version });
const newInstance = imports => new WebAssembly.Instance(module, imports);
const read = ({ exports }) => [ exports.args(), exports.env(), exports.prestat() ];

const first = newInstance(full.getImportObject());
const second = newInstance(empty.getImportObject());

assert.eq(read(second), [ 0, 0, EBADF ], 'nothing of the first instance');
assert.eq(read(first), [ 3, 2, 0 ]);

// The module doesn't import wasi_unstable.
assert.eq(read(newInstance({ wasi_unstable: full.wasiImport, [version]: empty.wasiImport })), [ 0, 0, EBADF ]);
assert.eq(read(newInstance({ wasi_unstable: empty.wasiImport, [version]: full.wasiImport })), [ 3, 2, 0 ]);
