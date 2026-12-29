// A module can call fd_renumber() with the same descriptor twice, which changes nothing, as in
// Node. neko crashed (NJS-432).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "fd_renumber" (func $renumber (param i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "fd_fdstat_get" (func $fdstat (param i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "fd_prestat_get" (func $prestat (param i32 i32) (result i32)))
//         (memory (export "memory") 1)
//         (export "fd_renumber" (func $renumber))
//         (export "fd_fdstat_get" (func $fdstat))
//         (export "fd_prestat_get" (func $prestat)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 7, 1, 96, 2, 127, 127, 1, 127,
    2, 117, 3, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 11, 102, 100, 95, 114, 101, 110, 117, 109, 98, 101, 114, 0, 0, 22, 119, 97, 115,
    105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 13, 102,
    100, 95, 102, 100, 115, 116, 97, 116, 95, 103, 101, 116, 0, 0, 22, 119, 97, 115, 105, 95, 115, 110,
    97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 14, 102, 100, 95, 112, 114,
    101, 115, 116, 97, 116, 95, 103, 101, 116, 0, 0,
    5, 3, 1, 0, 1,
    7, 57, 4, 6, 109, 101, 109, 111, 114, 121, 2, 0, 11, 102, 100, 95, 114, 101, 110, 117, 109, 98, 101,
    114, 0, 0, 13, 102, 100, 95, 102, 100, 115, 116, 97, 116, 95, 103, 101, 116, 0, 1, 14, 102, 100, 95,
    112, 114, 101, 115, 116, 97, 116, 95, 103, 101, 116, 0, 2,
]));

const ESUCCESS = 0;
const EBADF = 8;
const PREOPEN = 3;

const wasi = new WASI({ version: 'wasi_snapshot_preview1', preopens: { '/tests': import.meta.dirname } });
const instance = new WebAssembly.Instance(module, wasi.getImportObject());
const { fd_renumber, fd_fdstat_get, fd_prestat_get } = instance.exports;

for (const fd of [ 0, 1, 2, PREOPEN ]) {
    assert.eq(fd_renumber(fd, fd), ESUCCESS, `${fd} to itself`);
    assert.eq(fd_fdstat_get(fd, 0), ESUCCESS, `${fd} is still open`);
}

assert.eq(fd_prestat_get(PREOPEN, 0), ESUCCESS, 'the directory is still a preopened one');

// Node returns 0 here. wasmtime refuses it, like dup2().
assert.eq(fd_renumber(99, 99), EBADF, 'a descriptor that is not open');
