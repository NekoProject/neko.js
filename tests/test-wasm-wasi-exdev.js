// On Windows, WAMR returned EINVAL when a module renamed or linked a file to another drive (NJS-565).

import assert from 'neko:assert';
import path from 'neko:path';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "path_rename"
//           (func $rename (param i32 i32 i32 i32 i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "path_link"
//           (func $link (param i32 i32 i32 i32 i32 i32 i32) (result i32)))
//         (memory (export "memory") 1)
//         (export "path_rename" (func $rename))
//         (export "path_link" (func $link)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 22, 2, 96, 6, 127, 127, 127, 127, 127, 127, 1, 127, 96, 7, 127, 127, 127, 127, 127, 127, 127,
    1, 127,
    2, 73, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101,
    118, 105, 101, 119, 49, 11, 112, 97, 116, 104, 95, 114, 101, 110, 97, 109, 101, 0, 0, 22, 119,
    97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119,
    49, 9, 112, 97, 116, 104, 95, 108, 105, 110, 107, 0, 1,
    5, 3, 1, 0, 1,
    7, 36, 3, 6, 109, 101, 109, 111, 114, 121, 2, 0, 11, 112, 97, 116, 104, 95, 114, 101, 110, 97,
    109, 101, 0, 0, 9, 112, 97, 116, 104, 95, 108, 105, 110, 107, 0, 1,
]));

const EXDEV = 75;
const HERE = 3;
const THERE = 4;
const NAME_ADDRESS = 0;

const here = await neko.makeTempDir(path.join(neko.cwd, 'neko-wasi-exdev-XXXXXX'));
const there = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-wasi-exdev-XXXXXX'));

try {
    const file = await neko.open(path.join(here, 'file'), 'w');

    await file.close();

    const renameError = await neko.rename(path.join(here, 'file'), path.join(there, 'file')).catch(e => e);

    // Without an error, both directories are on one drive, and there is nothing to test.
    if (renameError) {
        assert.eq(renameError.code, 'EXDEV', 'the directories are on different drives');

        const wasi = new WASI({ version: 'wasi_snapshot_preview1', preopens: { '/here': here, '/there': there } });
        const instance = new WebAssembly.Instance(module, wasi.getImportObject());
        const { path_rename, path_link, memory } = instance.exports;
        const { written: nameLength } = new TextEncoder().encodeInto(
            'file', new Uint8Array(memory.buffer, NAME_ADDRESS));
        const name = [ NAME_ADDRESS, nameLength ];

        assert.eq(path_rename(HERE, ...name, THERE, ...name), EXDEV, 'path_rename() to another drive');
        assert.eq(path_link(HERE, 0, ...name, THERE, ...name), EXDEV, 'path_link() to another drive');
    }
} finally {
    await neko.remove(here, { recursive: true });
    await neko.remove(there, { recursive: true });
}
