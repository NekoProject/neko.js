// A memory has one Memory object, whichever way it is exported (NJS-86).

import assert from 'neko:assert';

// (module (import "env" "m" (memory 1))
//         (export "a" (memory 0))
//         (export "b" (memory 0))
//         (func (export "load") (param i32) (result i32) (i32.load8_u (local.get 0)))
//         (func (export "store") (param i32 i32) (i32.store8 (local.get 0) (local.get 1))))
const importer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 1, 127, 1, 127, 96, 2, 127, 127, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 1,
    3, 3, 2, 0, 1,
    7, 24, 4, 1, 97, 2, 0, 1, 98, 2, 0, 4, 108, 111, 97, 100, 0, 0, 5, 115, 116, 111, 114, 101, 0, 1,
    10, 19, 2, 7, 0, 32, 0, 45, 0, 0, 11, 9, 0, 32, 0, 32, 1, 58, 0, 0, 11,
]));
// (module (memory (export "a") (export "b") 1)
//         (func (export "load") (param i32) (result i32) (i32.load8_u (local.get 0)))
//         (func (export "store") (param i32 i32) (i32.store8 (local.get 0) (local.get 1))))
const definer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 11, 2, 96, 1, 127, 1, 127, 96, 2, 127, 127, 0,
    3, 3, 2, 0, 1,
    5, 3, 1, 0, 1,
    7, 24, 4, 1, 97, 2, 0, 1, 98, 2, 0, 4, 108, 111, 97, 100, 0, 0, 5, 115, 116, 111, 114, 101, 0, 1,
    10, 19, 2, 7, 0, 32, 0, 45, 0, 0, 11, 9, 0, 32, 0, 32, 1, 58, 0, 0, 11,
]));
{
    const m = new WebAssembly.Memory({ initial: 1 });
    const { a, b } = new WebAssembly.Instance(importer, { env: { m } }).exports;

    assert.is(a, m, 'an imported Memory is exported as the same object');
    assert.is(b, m, 'under every name');
}

{
    const first = new WebAssembly.Instance(definer).exports;
    const { buffer } = first.a;

    assert.ok(first.a instanceof WebAssembly.Memory);
    assert.is(first.a, first.b, 'a memory with two names is one object');

    first.store(1, 5);

    // Another module can import what this one exports.
    const second = new WebAssembly.Instance(importer, { env: { m: first.b } }).exports;

    assert.is(second.a, first.a, 'and passes on the same object');
    assert.is(first.a.buffer, buffer, 'with the same buffer');
    assert.eq(second.load(1), 5, 'the second module sees the memory of the first one');
    second.store(1, 6);
    assert.eq(first.load(1), 6, 'and the first one what the second one writes');

    assert.isNot(new WebAssembly.Instance(definer).exports.a, first.a, 'another instance has its own memory');
}
