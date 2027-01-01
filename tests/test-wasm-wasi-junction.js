// A junction on Windows always has an absolute target. A module can go through one that leads into a
// preopened directory, but not through any other (NJS-564).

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
const PREOPEN = 3;
const FD_READ = 1n << 1n;
const FD_ADDRESS = 0;
const NAME_ADDRESS = 16;

if (navigator.userAgentData.platform === 'Windows') {
    const temporary = await neko.makeTempDir(path.join(neko.tmpDir, 'test-wasi-XXXXXX'));
    const base = await neko.realPath(temporary); // The temporary directory can have a short name, "RUNNER~1".
    const inside = path.join(base, 'inside');
    const other = path.join(base, 'other');

    for (const directory of [ base, inside, other, path.join(inside, 'target'), path.join(inside, 'links'), path.join(base, 'inside2') ]) {
        await neko.makeDir(directory, { recursive: true });
        await neko.writeFile(path.join(directory, 'file.txt'), 'text');
    }

    const wasi = new WASI({ version: 'wasi_snapshot_preview1', preopens: { '/inside': inside, '/other': other } });
    const { path_open, memory } = new WebAssembly.Instance(module, wasi.getImportObject()).exports;
    const openThrough = async target => {
        const junction = path.join(inside, 'links', 'junction');

        await neko.symlink(target, junction, { type: 'junction' });

        const { written } = new TextEncoder().encodeInto(
            'links/junction/file.txt', new Uint8Array(memory.buffer, NAME_ADDRESS));
        const error = path_open(PREOPEN, 0, NAME_ADDRESS, written, 0, FD_READ, 0n, 0, FD_ADDRESS);

        await neko.remove(junction);

        return error;
    };

    try {
        assert.eq(await openThrough(path.join(inside, 'target')), ESUCCESS, 'a directory inside');
        assert.eq(await openThrough(path.join(inside, 'target').toUpperCase()), ESUCCESS, 'in other letter case');
        assert.eq(await openThrough(inside), ESUCCESS, 'the preopened directory');
        assert.eq(await openThrough(other), ESUCCESS, 'another preopened directory');
        assert.eq(await openThrough(base), ENOENT, 'the directory above');
        assert.eq(await openThrough(path.join(base, 'inside2')), ENOENT, 'a directory whose name starts the same');
    } finally {
        await neko.remove(base, { recursive: true });
    }
}
