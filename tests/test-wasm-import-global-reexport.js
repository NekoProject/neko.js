// A module that exports a Global which it imports exports the object it was given.

import assert from 'neko:assert';

// (module (import "env" "g" (global $g T)) (export "a" (global $g)) (export "b" (global $g)))
const types = { i32: 127, i64: 126, externref: 111, funcref: 112 };
const moduleFor = (type, mutable) => new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, types[type], Number(mutable),
    7, 9, 2, 1, 97, 3, 0, 1, 98, 3, 0,
]));
const link = (module, g) => new WebAssembly.Instance(module, { env: { g } }).exports;

for (const type of Object.keys(types)) {
    for (const mutable of [ false, true ]) {
        const g = new WebAssembly.Global({ value: type, mutable });
        const { a, b } = link(moduleFor(type, mutable), g);

        assert.is(a, g, `${mutable ? 'mutable' : 'immutable'} ${type}`);
        assert.is(b, g, `${mutable ? 'mutable' : 'immutable'} ${type} under a second name`);
    }
}

// A value of a small i64 stays a BigInt.
{
    const g = new WebAssembly.Global({ value: 'i64', mutable: true }, 1n);

    assert.is(link(moduleFor('i64', true), g).a.value, 1n);
}

// If the import is a number, there is no object to give back.
{
    const { a } = link(moduleFor('i32', false), 3);

    assert.ok(a instanceof WebAssembly.Global);
    assert.eq(a.value, 3);
}
