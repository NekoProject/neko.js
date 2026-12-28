// A WASI module can import its memory, also from the module that has the WASI
// functions, and neko:wasi uses that Memory (NJS-86).

import assert from 'neko:assert';
import { WASI } from 'neko:wasi';

// (module (import "wasi_snapshot_preview1" "sched_yield" (func $yield (result i32)))
//         (import "wasi_snapshot_preview1" "m" (memory 1))
//         (export "memory" (memory 0))
//         (func (export "_start")
//             (i32.store8 (i32.const 1) (i32.add (i32.load8_u (i32.const 1)) (i32.const 1)))
//             (drop (memory.grow (i32.const 1)))
//             (drop (call $yield))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 66, 2, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
    105, 101, 119, 49, 11, 115, 99, 104, 101, 100, 95, 121, 105, 101, 108, 100, 0, 0, 22, 119, 97, 115,
    105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118, 105, 101, 119, 49, 1, 109,
    2, 0, 1,
    3, 2, 1, 1,
    7, 19, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 6, 95, 115, 116, 97, 114, 116, 0, 1,
    10, 25, 1, 23, 0, 65, 1, 65, 1, 45, 0, 0, 65, 1, 106, 58, 0, 0, 65, 1, 64, 0, 26, 16, 0, 26, 11,
]));
const newWasi = () => new WASI({ version: 'wasi_snapshot_preview1', returnOnExit: true });

{
    const m = new WebAssembly.Memory({ initial: 1 });
    const { buffer } = m;
    const wasi = newWasi();

    new Uint8Array(buffer)[1] = 5;

    const instance = new WebAssembly.Instance(module, {
        wasi_snapshot_preview1: { ...wasi.wasiImport, m },
    });

    assert.is(instance.exports.memory, m, 'the module exports the Memory that it imports');
    assert.eq(wasi.start(instance), 0);
    assert.eq(buffer.byteLength, 0, 'the old buffer is detached after _start() has grown the memory');
    assert.eq(m.buffer.byteLength, 2 * 65536);
    assert.eq(new Uint8Array(m.buffer)[1], 6, 'the module read and wrote the Memory');
}

assert.throws(() => new WebAssembly.Instance(module, newWasi().getImportObject()), WebAssembly.LinkError,
    'WASI itself has no memory to import');
