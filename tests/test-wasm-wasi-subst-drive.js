// `subst` makes a drive of a directory. Windows calls the files on it by their path on the real drive, so a
// module has to find them by both paths (NJS-564).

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

const exists = file => neko.stat(file).then(() => true, () => false);
const subst = async (...args) => await neko.spawn([ 'subst', ...args ], { stdout: 'ignore', stderr: 'ignore' }).wait();

if (navigator.userAgentData.platform === 'Windows') {
    const temporary = await neko.makeTempDir(path.join(neko.tmpDir, 'test-wasi-XXXXXX'));
    const base = await neko.realPath(temporary); // The temporary directory can have a short name, "RUNNER~1".
    const root = path.join(base, 'root');
    let drive;

    for (const directory of [ base, root, path.join(root, 'current') ]) {
        await neko.makeDir(directory, { recursive: true });
        await neko.writeFile(path.join(directory, 'file.txt'), 'text');
    }

    for (const letter of 'ZYXWVUTSRQPONM') {
        if (!await exists(`${letter}:\\`)) {
            drive = `${letter}:`;
            break;
        }
    }

    await subst(drive, root);

    try {
        // wine has a `subst` that does nothing.
        if (await exists(`${drive}\\file.txt`)) {
            const wasi = new WASI({
                version: 'wasi_snapshot_preview1',
                preopens: { '.': `${drive}\\current`, '/': `${drive}\\` },
            });
            const { path_open, memory } = new WebAssembly.Instance(module, wasi.getImportObject()).exports;
            const open = name => {
                const { written } = new TextEncoder().encodeInto(name, new Uint8Array(memory.buffer, NAME_ADDRESS));

                return path_open(CURRENT_DIRECTORY, 0, NAME_ADDRESS, written, 0, FD_READ, 0n, 0, FD_ADDRESS);
            };

            assert.eq(open(`${drive}\\current\\file.txt`), ESUCCESS, 'in the current directory');
            assert.eq(open(`${drive}\\file.txt`), ESUCCESS, 'in the root');
            assert.eq(open(`${drive}/current/../file.txt`), ESUCCESS, 'with slashes and ".."');
            assert.eq(open(`${root}\\file.txt`), ESUCCESS, 'by the path on the real drive');
            assert.eq(open(`${drive}\\..\\file.txt`), ENOTCAPABLE, 'above the root');
            assert.eq(open(`${base}\\file.txt`), ENOENT, 'above the root, by the path on the real drive');
        }
    } finally {
        await subst(drive, '/d');
        await neko.remove(base, { recursive: true });
    }
}
