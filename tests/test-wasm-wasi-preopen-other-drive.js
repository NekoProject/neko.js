// WAMR looked for the files of a preopened directory on the current drive of Windows, whichever drive
// the directory is on (NJS-505).

import assert from 'neko:assert';
import path from 'neko:path';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "path_open"
//           (func $open (param i32 i32 i32 i32 i32 i64 i64 i32 i32) (result i32)))
//         (memory (export "memory") 1)
//         (export "path_open" (func $open)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 14, 1, 96, 9, 127, 127, 127, 127, 127, 126, 126, 127, 127, 1, 127,
    2, 36, 1, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 9, 112, 97, 116, 104, 95, 111, 112, 101, 110, 0, 0,
    5, 3, 1, 0, 1,
    7, 22, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 9, 112, 97, 116, 104, 95, 111, 112, 101, 110, 0, 0,
]));

const ESUCCESS = 0;
const PREOPEN = 3;
const FD_READ = 2n;
const FD_ADDRESS = 0;
const NAME_ADDRESS = 16;

const directory = path.join(import.meta.dirname, 'wasi');
const wasi = new WASI({ version: 'wasi_snapshot_preview1', preopens: { '/wasi': directory } });
const { path_open, memory } = new WebAssembly.Instance(module, wasi.getImportObject()).exports;
const { written: nameLength } = new TextEncoder().encodeInto(
    'test.wasm', new Uint8Array(memory.buffer, NAME_ADDRESS));

const isWindows = navigator.userAgentData.platform === 'Windows';
const roots = isWindows ? [ ...'CDEFGHIJKLMNOPQRSTUVWXYZ' ].map(letter => `${letter}:\\`) : [ '/' ];

for (const root of roots) {
    try {
        neko.chdir(root);
    } catch {
        continue; // There is no such drive.
    }

    const error = path_open(PREOPEN, 0, NAME_ADDRESS, nameLength, 0, FD_READ, 0n, 0, FD_ADDRESS);

    assert.eq(error, ESUCCESS, `path_open() in ${directory} from ${root}`);
}
