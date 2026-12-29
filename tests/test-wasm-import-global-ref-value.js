// Without a Global, an immutable import of type externref takes any value, and one of type funcref
// takes null and WebAssembly functions. Anything else is a LinkError (NJS-380).

import assert from 'neko:assert';

const { Global, Instance, LinkError, Memory, Table } = WebAssembly;

// (module (import "env" "g" (global $g externref))
//         (export "g" (global $g))
//         (func (export "get") (result externref) (global.get $g)))
const externref = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 111,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 111, 0,
    3, 2, 1, 0,
    7, 11, 2, 3, 103, 101, 116, 0, 0, 1, 103, 3, 0,
    10, 6, 1, 4, 0, 35, 0, 11,
]));
// (module (import "env" "g" (global $g funcref))
//         (export "g" (global $g))
//         (func (export "get") (result funcref) (global.get $g)))
const funcref = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 112,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 112, 0,
    3, 2, 1, 0,
    7, 11, 2, 3, 103, 101, 116, 0, 0, 1, 103, 3, 0,
    10, 6, 1, 4, 0, 35, 0, 11,
]));
// (module (import "env" "g" (global $g (mut externref))))
const mutableExternref = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 111, 1,
]));
// (module (import "env" "g" (global $g (mut funcref))))
const mutableFuncref = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 112, 1,
]));
// (module (table (export "t") 1 funcref)
//         (func $hidden (result i32) (i32.const 8))
//         (elem (i32.const 0) func $hidden)
//         (func (export "f") (result i32) (i32.const 7)))
const definer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 3, 2, 0, 0,
    4, 4, 1, 112, 0, 1,
    7, 9, 2, 1, 116, 1, 0, 1, 102, 0, 1,
    9, 7, 1, 0, 65, 0, 11, 1, 0,
    10, 11, 2, 4, 0, 65, 8, 11, 4, 0, 65, 7, 11,
]));
const link = (module, env) => new Instance(module, { env }).exports;
const { f, t } = new Instance(definer).exports;
const values = [
    'text', '', 3, -0, NaN, 3n, true, false, Symbol('s'), null, undefined, {}, [], () => 1, f, Object.create(null),
    new Memory({ initial: 0 }), new Table({ element: 'anyfunc', initial: 0 }), Global,
    // Not a Global itself.
    new Proxy(new Global({ value: 'i32' }), {}), Object.create(new Global({ value: 'externref' })),
];

for (const value of values) {
    const name = `${typeof value} ${Object.prototype.toString.call(value)}`;
    const { g, get } = link(externref, { g: value });

    assert.is(get(), value, name);
    assert.ok(g instanceof Global, 'the module exports a new Global');
    assert.is(g.value, value, name);
    assert.throws(() => {
        g.value = 1;
    }, TypeError, 'which is immutable');
    assert.throws(() => link(mutableExternref, { g: value }), LinkError, `${name} for a mutable one`);
}

// A missing one is undefined.
assert.is(link(externref, {}).get(), undefined);
assert.throws(() => link(mutableExternref, {}), LinkError);

// A Global has to be of the right type, also for an externref.
assert.throws(() => link(externref, { g: new Global({ value: 'i32' }) }), LinkError);
assert.throws(() => link(externref, { g: new Global({ value: 'externref', mutable: true }) }), LinkError);

for (const value of [ null, f, t.get(0) ]) {
    const { g, get } = link(funcref, { g: value });

    assert.is(get(), value);
    assert.is(g.value, value);
    assert.throws(() => link(mutableFuncref, { g: value }), LinkError);
}

for (const value of [ ...values.filter(v => v !== null && v !== f), f.bind(), new Proxy(f, {}) ]) {
    const name = `${typeof value} ${Object.prototype.toString.call(value)}`;

    assert.throws(() => link(funcref, { g: value }), LinkError, name);
    assert.throws(() => link(mutableFuncref, { g: value }), LinkError, `${name} for a mutable one`);
}

assert.throws(() => link(funcref, {}), LinkError);
assert.throws(() => link(funcref, { g: 3 }), /#env#g must be null or a WebAssembly function/);
