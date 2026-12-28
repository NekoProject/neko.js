// `neko run` gives a module WASI under each name that it can have, wasi_unstable in old
// modules (NJS-314).

import assert from 'neko:assert';
import path from 'neko:path';

// Exit with the number of arguments.
// (module (import "wasi_unstable" "args_sizes_get" (func $args (param i32 i32) (result i32)))
//         (import "wasi_unstable" "proc_exit" (func $exit (param i32)))
//         (memory (export "memory") 1)
//         (func (export "_start")
//             (drop (call $args (i32.const 0) (i32.const 4))) (call $exit (i32.load8_u (i32.const 0)))))
const unstable = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 14, 3, 96, 2, 127, 127, 1, 127, 96, 1, 127, 0, 96, 0, 0,
    2, 58, 2, 13, 119, 97, 115, 105, 95, 117, 110, 115, 116, 97, 98, 108, 101, 14, 97, 114, 103, 115,
    95, 115, 105, 122, 101, 115, 95, 103, 101, 116, 0, 0, 13, 119, 97, 115, 105, 95, 117, 110, 115, 116,
    97, 98, 108, 101, 9, 112, 114, 111, 99, 95, 101, 120, 105, 116, 0, 1,
    3, 2, 1, 2,
    5, 3, 1, 0, 1,
    7, 19, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 6, 95, 115, 116, 97, 114, 116, 0, 2,
    10, 18, 1, 16, 0, 65, 0, 65, 4, 16, 0, 26, 65, 0, 45, 0, 0, 16, 1, 11,
]);
// (module (import "wasi_unstable" "args_sizes_get" (func $args (param i32 i32) (result i32)))
//         (import "wasi_snapshot_preview1" "proc_exit" (func $exit (param i32)))
//         (memory (export "memory") 1)
//         (func (export "_start")
//             (drop (call $args (i32.const 0) (i32.const 4))) (call $exit (i32.load8_u (i32.const 0)))))
const both = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 14, 3, 96, 2, 127, 127, 1, 127, 96, 1, 127, 0, 96, 0, 0,
    2, 67, 2, 13, 119, 97, 115, 105, 95, 117, 110, 115, 116, 97, 98, 108, 101, 14, 97, 114, 103, 115,
    95, 115, 105, 122, 101, 115, 95, 103, 101, 116, 0, 0, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112,
    115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 9, 112, 114, 111, 99, 95, 101, 120,
    105, 116, 0, 1,
    3, 2, 1, 2,
    5, 3, 1, 0, 1,
    7, 19, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 6, 95, 115, 116, 97, 114, 116, 0, 2,
    10, 18, 1, 16, 0, 65, 0, 65, 4, 16, 0, 26, 65, 0, 45, 0, 0, 16, 1, 11,
]);

const dir = await neko.makeTempDir(path.join(neko.tmpDir, 'test_wasi_unstable_XXXXXX'));

try {
    for (const [ name, bytes ] of Object.entries({ unstable, both })) {
        const file = path.join(dir, `${name}.wasm`);

        await neko.writeFile(file, bytes);

        const proc = neko.spawn([ neko.exePath, 'run', file, 'a', 'b' ], { stdout: 'pipe', stderr: 'pipe' });
        const [ status, stderr ] = await Promise.all([ proc.wait(), proc.stderr.text(), proc.stdout.text() ]);

        assert.eq(status.exit_status, 3, `${name}: ${stderr}`);
    }
} finally {
    await neko.remove(dir);
}
