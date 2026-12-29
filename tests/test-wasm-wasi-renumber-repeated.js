// Each fd_renumber() closes one descriptor. WAMR counted two, and once its count was below zero,
// path_open() never returned (NJS-432).

import assert from 'neko:assert';
import path from 'neko:path';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "fd_renumber" (func $renumber (param i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "path_open"
//           (func $open (param i32 i32 i32 i32 i32 i64 i64 i32 i32) (result i32)))
//         (memory (export "memory") 1)
//         (export "fd_renumber" (func $renumber))
//         (export "path_open" (func $open)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 20, 2, 96, 2, 127, 127, 1, 127, 96, 9, 127, 127, 127, 127, 127, 126, 126, 127, 127, 1, 127,
    2, 73, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 11, 102, 100, 95, 114, 101, 110, 117, 109, 98, 101, 114, 0, 0, 22, 119, 97, 115,
    105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 9, 112,
    97, 116, 104, 95, 111, 112, 101, 110, 0, 1,
    5, 3, 1, 0, 1,
    7, 36, 3, 6, 109, 101, 109, 111, 114, 121, 2, 0, 11, 102, 100, 95, 114, 101, 110, 117, 109, 98, 101,
    114, 0, 0, 9, 112, 97, 116, 104, 95, 111, 112, 101, 110, 0, 1,
]));

const ESUCCESS = 0;
const PREOPEN = 3;
const FD_READ = 2n;
const FD_ADDRESS = 0;
const NAME_ADDRESS = 16;

const wasi = new WASI({
    version: 'wasi_snapshot_preview1',
    preopens: { '/wasi': path.join(import.meta.dirname, 'wasi') },
});
const instance = new WebAssembly.Instance(module, wasi.getImportObject());
const { fd_renumber, path_open, memory } = instance.exports;
const { written: nameLength } = new TextEncoder().encodeInto(
    'test.wasm', new Uint8Array(memory.buffer, NAME_ADDRESS));

function open() {
    const error = path_open(PREOPEN, 0, NAME_ADDRESS, nameLength, 0, FD_READ, 0n, 0, FD_ADDRESS);

    assert.eq(error, ESUCCESS, 'path_open()');

    return new DataView(memory.buffer).getUint32(FD_ADDRESS, true);
}

const target = open();

for (let i = 0; i < 20; i++) {
    assert.eq(fd_renumber(open(), target), ESUCCESS, `fd_renumber() ${i}`);
}
