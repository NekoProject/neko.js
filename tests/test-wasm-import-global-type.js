// What is passed for a global import has to be of the declared type and
// mutability. Anything else is a LinkError, and not a converted value.

import assert from 'neko:assert';

// (module (import "env" "g" (global $g T)) (export "g" (global $g)))
const types = { i32: 127, i64: 126, f32: 125, f64: 124, externref: 111, funcref: 112 };
const moduleFor = (type, mutable) => new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, types[type], Number(mutable),
    7, 5, 1, 1, 103, 3, 0,
]));
const link = (module, g) => new WebAssembly.Instance(module, { env: { g } }).exports.g.value;

// The example of NJS-217.
{
    const module = moduleFor('i32', false);

    assert.eq(link(module, new WebAssembly.Global({ value: 'i32', mutable: false }, 3.5)), 3);
    assert.throws(() => link(module, new WebAssembly.Global({ value: 'f64', mutable: false }, 3.5)),
        WebAssembly.LinkError, 'another type');
    assert.throws(() => link(module, new WebAssembly.Global({ value: 'i32', mutable: true }, 3.5)),
        WebAssembly.LinkError, 'another mutability');
}

const declarations = Object.keys(types).flatMap(type => [ [ type, false ], [ type, true ] ]);

for (const [ type, mutable ] of declarations) {
    const module = moduleFor(type, mutable);

    for (const [ otherType, otherMutable ] of declarations) {
        const g = new WebAssembly.Global({ value: otherType, mutable: otherMutable });
        const what = `${otherMutable ? 'mutable ' : ''}${otherType} for ${mutable ? 'mutable ' : ''}${type}`;

        if (type === otherType && mutable === otherMutable) {
            assert.eq(link(module, g), g.value, what);
        } else {
            assert.throws(() => link(module, g), WebAssembly.LinkError, what);
        }
    }
}

// Without a Global, only an immutable import can be linked, to a value of the right kind.
for (const type of [ 'i32', 'i64', 'f32', 'f64' ]) {
    const [ right, wrong ] = type === 'i64' ? [ 3n, 3 ] : [ 3, 3n ];

    // The value of a small i64 that a module exports is a Number.
    assert.eq(Number(link(moduleFor(type, false), right)), 3, `${typeof right} for ${type}`);
    assert.throws(() => link(moduleFor(type, false), wrong), WebAssembly.LinkError, `${typeof wrong} for ${type}`);
}

for (const type of Object.keys(types)) {
    for (const value of [ 3, 3n ]) {
        assert.throws(() => link(moduleFor(type, true), value), WebAssembly.LinkError,
            `${typeof value} for mutable ${type}`);
    }
}

// The error says what is wrong.
assert.throws(() => link(moduleFor('i32', true), new WebAssembly.Global({ value: 'f64' })),
    /#env#g is a global of type f64, but the module declares it as mutable i32/);
assert.throws(() => link(moduleFor('i32', true), 3), /#env#g is mutable, so it must be a WebAssembly\.Global/);
assert.throws(() => link(moduleFor('i64', false), 3), /#env#g must be a bigint/);

// A failed link leaves the Global as it was, and the module usable.
{
    const module = moduleFor('f64', true);
    const g = new WebAssembly.Global({ value: 'i64', mutable: true }, 2n ** 40n);
    const h = new WebAssembly.Global({ value: 'f64', mutable: true }, 1.5);

    assert.throws(() => link(module, g), WebAssembly.LinkError);
    assert.eq(g.value, 2n ** 40n, 'the value is unchanged');
    assert.eq(link(module, h), 1.5, 'the module can be linked to the right Global');
}
