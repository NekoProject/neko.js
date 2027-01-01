// `neko run program.wasm C:\dir\name` works, although wasi-libc takes the path for a name in the current
// directory. It did so only because a module could open any file with such a path (NJS-564).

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
const ENOENT = 44;
const ENOTCAPABLE = 76;
const CURRENT_DIRECTORY = 3;
const FD_READ = 1n << 1n;
const FD_ADDRESS = 0;
const NAME_ADDRESS = 16;

if (navigator.userAgentData.platform === 'Windows') {
    const temporary = await neko.makeTempDir(path.join(neko.tmpDir, 'test-wasi-XXXXXX'));
    const base = await neko.realPath(temporary); // The temporary directory can have a short name, "RUNNER~1".
    const root = path.join(base, 'root');
    const current = path.join(root, 'current');

    const other = path.join(root, 'other');

    for (const directory of [ base, root, current, other ]) {
        await neko.makeDir(directory, { recursive: true });
        await neko.writeFile(path.join(directory, 'file.txt'), 'text');
    }

    await neko.symlink(other, path.join(current, 'junction'), { type: 'junction' });

    const wasi = new WASI({ version: 'wasi_snapshot_preview1', preopens: { '.': current, '/': root } });
    const { path_open, memory } = new WebAssembly.Instance(module, wasi.getImportObject()).exports;
    const open = name => {
        const { written } = new TextEncoder().encodeInto(name, new Uint8Array(memory.buffer, NAME_ADDRESS));

        return path_open(CURRENT_DIRECTORY, 0, NAME_ADDRESS, written, 0, FD_READ, 0n, 0, FD_ADDRESS);
    };

    try {
        assert.eq(open(`${current}\\file.txt`), ESUCCESS, 'in the current directory');
        assert.eq(open(`${root}\\file.txt`), ESUCCESS, 'in the other directory');
        assert.eq(open(`${root}\\file.txt`.replaceAll('\\', '/')), ESUCCESS, 'with slashes');
        // The path starts with both directories, but only leads into the other one.
        assert.eq(open(`${current}\\..\\file.txt`), ESUCCESS, 'from the current directory into the other one');
        assert.eq(open(`${current}\\junction\\file.txt`), ESUCCESS, 'through a junction into the other one');
        assert.eq(open(`${base}\\file.txt`), ENOENT, 'outside of both');
        assert.eq(open(`${root}\\..\\file.txt`), ENOTCAPABLE, 'outside of both, with ".."');
    } finally {
        await neko.remove(base, { recursive: true });
    }
}
