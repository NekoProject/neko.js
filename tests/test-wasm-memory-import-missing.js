// A module that imports a memory needs a WebAssembly.Memory. It doesn't get one
// of its own, whatever the import is called (NJS-86).

import assert from 'neko:assert';

const { LinkError } = WebAssembly;

// (module (import "env" "m" (memory 1)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 1,
]));
for (const m of [ undefined, null, {}, 1, new ArrayBuffer(65536), new WebAssembly.Global({ value: 'i32' }, 0) ]) {
    assert.throws(() => new WebAssembly.Instance(module, { env: { m } }), LinkError, `${m} is not a Memory`);
}

assert.throws(() => new WebAssembly.Instance(module, { env: {} }), LinkError, 'nothing with this name');

// WAMR resolves the functions of these modules itself, but not a memory.
{
    // (module (import "wasi_snapshot_preview1" "m" (memory 1))
    //         (func (export "load") (param i32) (result i32) (i32.load8_u (local.get 0))))
    const wasi = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 6, 1, 96, 1, 127, 1, 127,
        2, 29, 1, 22, 119, 97, 115, 105, 95, 115, 110, 97, 112, 115, 104, 111, 116, 95, 112, 114, 101, 118,
        105, 101, 119, 49, 1, 109, 2, 0, 1,
        3, 2, 1, 0,
        7, 8, 1, 4, 108, 111, 97, 100, 0, 0,
        10, 9, 1, 7, 0, 32, 0, 45, 0, 0, 11,
    ]));
    const wasi_snapshot_preview1 = { m: new WebAssembly.Memory({ initial: 1 }) };

    // Node.js throws a TypeError for a missing module, and we a LinkError.
    assert.throws(() => new WebAssembly.Instance(wasi, {}), /wasi_snapshot_preview1/, 'no WASI module');
    assert.throws(() => new WebAssembly.Instance(wasi, { wasi_snapshot_preview1: {} }), LinkError, 'no memory in it');

    new Uint8Array(wasi_snapshot_preview1.m.buffer)[0] = 8;
    assert.eq(new WebAssembly.Instance(wasi, { wasi_snapshot_preview1 }).exports.load(0), 8, 'a Memory');
}
