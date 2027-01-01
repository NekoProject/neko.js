// On Windows, a module left its preopened directory with a path that starts with a drive (NJS-564).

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

const ENOENT = 44;
const ENOTCAPABLE = 76;
const PREOPEN = 3;
const O_CREAT = 1;
const FD_READ = 1n << 1n;
const FD_WRITE = 1n << 6n;
const FD_ADDRESS = 0;
const NAME_ADDRESS = 16;

const exists = file => neko.stat(file).then(() => true, () => false);
const isWindows = navigator.userAgentData.platform === 'Windows';
const base = await neko.makeTempDir(path.join(neko.tmpDir, 'test-wasi-XXXXXX'));
const inside = path.join(base, 'inside');
const secret = path.join(base, 'secret.txt');
const created = path.join(base, 'created.txt');

await neko.makeDir(inside);
await neko.writeFile(secret, 'secret');

const wasi = new WASI({ version: 'wasi_snapshot_preview1', preopens: { '/inside': inside } });
const { path_open, memory } = new WebAssembly.Instance(module, wasi.getImportObject()).exports;
const open = (name, flags, rights) => {
    const { written } = new TextEncoder().encodeInto(name, new Uint8Array(memory.buffer, NAME_ADDRESS));

    return path_open(PREOPEN, 0, NAME_ADDRESS, written, flags, rights, 0n, 0, FD_ADDRESS);
};

const spellings = isWindows
    ? [ file => file, file => file.replaceAll('\\', '/'), file => `./${file}` ]
    : [ file => file ];
const refused = isWindows ? ENOENT : ENOTCAPABLE;
const previous = neko.cwd;

try {
    for (const spell of spellings) {
        assert.eq(open(spell(secret), 0, FD_READ), refused, `open ${spell(secret)}`);
        assert.eq(open(spell(created), O_CREAT, FD_WRITE), refused, `create ${spell(created)}`);
        assert.eq(await exists(created), false, `${spell(created)} is not created`);
    }

    if (isWindows) {
        // "C:name" is a file in the current directory of the drive, or a stream of the file "C" in the directory.
        const drive = base.slice(0, 2);

        neko.chdir(base);
        assert.eq(open(`${drive}secret.txt`, 0, FD_READ), ENOENT, 'open a file in the current directory');
        open(`${drive}created.txt`, O_CREAT, FD_WRITE);
        assert.eq(await exists(created), false, 'no file is created in the current directory');
    }
} finally {
    neko.chdir(previous);
    await neko.remove(base, { recursive: true });
}
