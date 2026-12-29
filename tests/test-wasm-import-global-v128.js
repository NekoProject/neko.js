// JS cannot read or create a v128 Global, but it can pass one from module to module.

import assert from 'neko:assert';

// (module (global $g (export "g") (mut v128) (v128.const i32x4 9 0 0 0))
//         (func (export "get") (result i32) (i32x4.extract_lane 0 (global.get $g)))
//         (func (export "set") (param i32) (global.set $g (i32x4.splat (local.get 0)))))
const mutableDefiner = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 1, 127, 0,
    3, 3, 2, 0, 1,
    6, 22, 1, 123, 1, 253, 12, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 11,
    7, 17, 3, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1, 1, 103, 3, 0,
    10, 18, 2, 7, 0, 35, 0, 253, 27, 0, 11, 8, 0, 32, 0, 253, 17, 36, 0, 11,
]);

// The same functions, with (import "env" "g" (global $g (mut v128))).
const mutableImporter = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 1, 127, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 123, 1,
    3, 3, 2, 0, 1,
    7, 13, 2, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1,
    10, 18, 2, 7, 0, 35, 0, 253, 27, 0, 11, 8, 0, 32, 0, 253, 17, 36, 0, 11,
]);

// (module (global (export "g") v128 (v128.const i32x4 9 0 0 0)))
const definer = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    6, 22, 1, 123, 0, 253, 12, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 11,
    7, 5, 1, 1, 103, 3, 0,
]);

// (module (import "env" "g" (global $g v128))
//         (func (export "get") (result i32) (i32x4.extract_lane 0 (global.get $g))))
const importer = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 123, 0,
    3, 2, 1, 0,
    7, 7, 1, 3, 103, 101, 116, 0, 0,
    10, 9, 1, 7, 0, 35, 0, 253, 27, 0, 11,
]);

const link = (bytes, env) => new WebAssembly.Instance(new WebAssembly.Module(bytes), { env }).exports;

// On Windows, WAMR is built without SIMD and doesn't load these modules.
if (navigator.userAgentData.platform !== 'Windows') {
    const a = link(mutableDefiner, {});
    const b = link(mutableImporter, { g: a.g });

    assert.eq(b.get(), 9, 'the importer starts with the value of the definer');
    b.set(5);
    assert.eq(a.get(), 5, 'the definer sees a write of the importer');
    a.set(6);
    assert.eq(b.get(), 6, 'the importer sees a write of the definer');

    const immutable = link(definer, {});

    assert.eq(link(importer, { g: immutable.g }).get(), 9, 'an immutable one is copied');
    assert.throws(() => link(importer, { g: a.g }), WebAssembly.LinkError, 'a mutable one for an immutable one');
    assert.throws(() => link(mutableImporter, { g: immutable.g }), WebAssembly.LinkError, 'and the other way round');

    // No JS value can stand for a v128. A number used to end the process (NJS-473).
    for (const g of [ 1, 1n, null, undefined, 'text' ]) {
        assert.throws(() => link(importer, { g }), WebAssembly.LinkError, `${typeof g} for an immutable one`);
        assert.throws(() => link(mutableImporter, { g }), WebAssembly.LinkError, `${typeof g} for a mutable one`);
    }
}
