// The functions on `wasiImport` can be passed one by one, and under other names (NJS-434).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

const { Instance } = WebAssembly;

// (module (import "wasi_snapshot_preview1" "proc_exit" (func $exit (param i32)))
//         (import "env" "count" (func $count (param i32 i32) (result i32)))
//         (memory (export "memory") 1)
//         (func (export "_start")
//             (drop (call $count (i32.const 0) (i32.const 4))) (call $exit (i32.load8_u (i32.const 0)))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 14, 3, 96, 1, 127, 0, 96, 2, 127, 127, 1, 127, 96, 0, 0,
    2, 48, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 9, 112, 114, 111, 99, 95, 101, 120, 105, 116, 0, 0, 3, 101, 110, 118, 5, 99, 111,
    117, 110, 116, 0, 1,
    3, 2, 1, 2,
    5, 3, 1, 0, 1,
    7, 19, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 6, 95, 115, 116, 97, 114, 116, 0, 2,
    10, 18, 1, 16, 0, 65, 0, 65, 4, 16, 1, 26, 65, 0, 45, 0, 0, 16, 0, 11,
]));

const version = 'wasi_snapshot_preview1';

function newWasi(args) {
    const wasi = new WASI({ version, args });
    const { proc_exit, args_sizes_get, environ_sizes_get } = wasi.wasiImport;

    return { wasi, proc_exit, args_sizes_get, environ_sizes_get };
}

{
    // The instance has the options of the WASI object, so start() takes it.
    const { wasi, proc_exit, args_sizes_get } = newWasi([ 'a', 'b', 'c' ]);
    const instance = new Instance(module, { [version]: { proc_exit }, env: { count: args_sizes_get } });

    assert.eq(wasi.start(instance), 3);
}

{
    const { wasi, proc_exit, environ_sizes_get } = newWasi([ 'a', 'b', 'c' ]);
    const instance = new Instance(module, { [version]: { proc_exit }, env: { count: environ_sizes_get } });

    assert.eq(wasi.start(instance), 0, 'the function that was passed counts, and not a name');
}

{
    const { proc_exit, args_sizes_get } = newWasi([]);
    const functions = Object.entries(new WASI({ version }).wasiImport);

    assert.ok(functions.length > 40, 'the functions are visible');
    assert.ok(functions.every(([ name, fn ]) => typeof fn === 'function' && fn.name === name));
    // In JS there is no instance whose memory they could use.
    assert.throws(() => proc_exit(0), /^Error: proc_exit\(\) can only be called by a WebAssembly instance/);
    assert.throws(() => args_sizes_get(0, 4), Error);
}
