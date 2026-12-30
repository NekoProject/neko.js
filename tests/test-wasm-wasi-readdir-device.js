// fd_readdir() of a device returns ENOTDIR, as in Node. neko crashed when the module had read and
// closed a directory before (NJS-504).

import assert from 'neko:assert';
import path from 'neko:path';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "fd_readdir" (func $readdir (param i32 i32 i32 i64 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "path_open"
//           (func $open (param i32 i32 i32 i32 i32 i64 i64 i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "fd_close" (func $close (param i32) (result i32)))
//         (memory (export "memory") 1)
//         (export "fd_readdir" (func $readdir))
//         (export "fd_close" (func $close))
//         (export "path_open" (func $open)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 28, 3, 96, 5, 127, 127, 127, 126, 127, 1, 127, 96, 9, 127, 127, 127, 127, 127, 126, 126, 127,
    127, 1, 127, 96, 1, 127, 1, 127,
    2, 106, 3, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 10, 102, 100, 95, 114, 101, 97, 100, 100, 105, 114, 0, 0, 22, 119, 97, 115, 105,
    95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 9, 112, 97,
    116, 104, 95, 111, 112, 101, 110, 0, 1, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111,
    116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 8, 102, 100, 95, 99, 108, 111, 115, 101, 0, 2,
    5, 3, 1, 0, 1,
    7, 46, 4, 6, 109, 101, 109, 111, 114, 121, 2, 0, 10, 102, 100, 95, 114, 101, 97, 100, 100, 105, 114,
    0, 0, 8, 102, 100, 95, 99, 108, 111, 115, 101, 0, 2, 9, 112, 97, 116, 104, 95, 111, 112, 101, 110,
    0, 1,
]));

const ESUCCESS = 0;
const ENOTDIR = 54;
const WASI_DIRECTORY = 3;
const DEV_DIRECTORY = 4;
const RIGHT_FD_READDIR = 1n << 14n;
const RESULT_ADDRESS = 0;
const NAME_ADDRESS = 16;
const ENTRIES_ADDRESS = 1024;
const ENTRIES_SIZE = 256;

// Windows has no directory with devices in it.
if (navigator.userAgentData.platform !== 'Windows') {
    const wasi = new WASI({
        version: 'wasi_snapshot_preview1',
        preopens: { '/wasi': path.join(import.meta.dirname, 'wasi'), '/dev': '/dev' },
    });
    const instance = new WebAssembly.Instance(module, wasi.getImportObject());
    const { fd_readdir, fd_close, path_open, memory } = instance.exports;

    const open = (directory, name) => {
        const { written } = new TextEncoder().encodeInto(name, new Uint8Array(memory.buffer, NAME_ADDRESS));
        const error = path_open(directory, 0, NAME_ADDRESS, written, 0, RIGHT_FD_READDIR, 0n, 0, RESULT_ADDRESS);

        assert.eq(error, ESUCCESS, `path_open() of ${name}`);

        return new DataView(memory.buffer).getUint32(RESULT_ADDRESS, true);
    };
    const readdir = fd => fd_readdir(fd, ENTRIES_ADDRESS, ENTRIES_SIZE, 0n, RESULT_ADDRESS);

    // All directories are closed before the first device is opened, so that devices get their memory.
    // With one directory at a time, a build with the bug often passes: that depends on the layout of
    // the heap, which even the paths of the executable and of this file change.
    const directories = Array.from({ length: 50 }, () => open(WASI_DIRECTORY, '.'));

    for (const directory of directories) {
        assert.eq(readdir(directory), ESUCCESS, 'a directory');
    }

    for (const directory of directories) {
        assert.eq(fd_close(directory), ESUCCESS, 'fd_close() of a directory');
    }

    for (let i = 0; i < 50; i++) {
        assert.eq(readdir(open(DEV_DIRECTORY, 'null')), ENOTDIR, 'a device');
    }
}
