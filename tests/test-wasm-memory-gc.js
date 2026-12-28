// A memory lives as long as an instance, its Memory object or an ArrayBuffer of
// it does, and is freed after that, also if they refer to each other (NJS-86,
// NJS-313).

import assert from 'neko:assert';

// (module (memory (export "m") 16)
//         (func (export "load") (param i32) (result i32) (i32.load8_u (local.get 0)))
//         (func (export "store") (param i32 i32) (i32.store8 (local.get 0) (local.get 1))))
const definer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 1, 127, 1, 127, 96, 2, 127, 127, 0,
    3, 3, 2, 0, 1,
    5, 3, 1, 0, 16,
    7, 20, 3, 1, 109, 2, 0, 4, 108, 111, 97, 100, 0, 0, 5, 115, 116, 111, 114, 101, 0, 1,
    10, 19, 2, 7, 0, 32, 0, 45, 0, 0, 11, 9, 0, 32, 0, 32, 1, 58, 0, 0, 11,
]));
// (module (import "env" "m" (memory 1))
//         (export "m" (memory 0))
//         (func (export "load") (param i32) (result i32) (i32.load8_u (local.get 0)))
//         (func (export "store") (param i32 i32) (i32.store8 (local.get 0) (local.get 1)))
//         (func (export "grow") (param i32) (result i32) (memory.grow (local.get 0))))
const importer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 1, 127, 1, 127, 96, 2, 127, 127, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 1,
    3, 4, 3, 0, 1, 0,
    7, 27, 4, 1, 109, 2, 0, 4, 108, 111, 97, 100, 0, 0, 5, 115, 116, 111, 114, 101, 0, 1, 4, 103, 114,
    111, 119, 0, 2,
    10, 26, 3, 7, 0, 32, 0, 45, 0, 0, 11, 9, 0, 32, 0, 32, 1, 58, 0, 0, 11, 6, 0, 32, 0, 64, 0, 11,
]));
const gc = () => neko.engine.gc.run();

// NJS-313: only the ArrayBuffer is left.
{
    const buffer = (() => {
        const { m } = new WebAssembly.Instance(definer).exports;

        new Uint8Array(m.buffer)[0] = 65;

        return m.buffer;
    })();

    gc();
    assert.eq(buffer.byteLength, 16 * 65536);
    assert.eq(new Uint8Array(buffer)[0], 65, 'the ArrayBuffer keeps the memory');
}

// The instance that defines the memory is gone, and one that imports it is left.
{
    let exports = (() => {
        const { m, store } = new WebAssembly.Instance(definer).exports;

        store(7, 77);

        return new WebAssembly.Instance(importer, { env: { m } }).exports;
    })();

    gc();
    assert.eq(exports.load(7), 77, 'the importing instance keeps the memory');
    assert.eq(exports.grow(500), 16);
    assert.eq(exports.load(7), 77);
    exports.store(516 * 65536 - 1, 3);

    const { m } = exports;

    exports = null;
    gc();
    assert.eq(new Uint8Array(m.buffer)[516 * 65536 - 1], 3, 'the Memory object keeps the memory');
}

// Only a function of the instance is left. It still detaches the ArrayBuffer.
{
    const { grow, buffer } = (() => {
        const m = new WebAssembly.Memory({ initial: 1 });

        return { grow: new WebAssembly.Instance(importer, { env: { m } }).exports.grow, buffer: m.buffer };
    })();

    gc();
    assert.eq(buffer.byteLength, 65536);
    assert.eq(grow(500), 1);
    assert.eq(buffer.byteLength, 0, 'the ArrayBuffer is detached');
}

// The Memory, its ArrayBuffer, the instance and the function it imports refer to each other.
{
    // (module (import "env" "f" (func $f))
    //         (import "env" "m" (memory 1))
    //         (export "m" (memory 0)))
    const calling = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 4, 1, 96, 0, 0,
        2, 18, 2, 3, 101, 110, 118, 1, 102, 0, 0, 3, 101, 110, 118, 1, 109, 2, 0, 1,
        7, 5, 1, 1, 109, 2, 0,
    ]));
    const rounds = 20;
    let freed = 0;
    const registry = new FinalizationRegistry(() => {
        freed++;
    });

    for (let i = 0; i < rounds; i++) {
        (() => {
            const m = new WebAssembly.Memory({ initial: 1 });
            let instance = null;
            const f = () => [ instance, m ];

            instance = new WebAssembly.Instance(calling, { env: { m, f } });
            m.instance = instance;
            m.buffer.owner = m;
            registry.register(m, null);
        })();
    }

    gc();
    await new Promise(resolve => setTimeout(resolve, 10));
    assert.eq(freed, rounds, 'all of them are collected');
}
