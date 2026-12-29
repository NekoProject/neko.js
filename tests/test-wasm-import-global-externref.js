// A module reads the value of a Global of type externref that it imports, and shares a mutable
// one with JS and with every other instance that imports it (NJS-380).

import assert from 'neko:assert';

const { Global, Instance } = WebAssembly;
const value = 'externref';

// (module (import "env" "g" (global $g externref))
//         (func (export "get") (result externref) (global.get $g)))
const reader = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 111,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 111, 0,
    3, 2, 1, 0,
    7, 7, 1, 3, 103, 101, 116, 0, 0,
    10, 6, 1, 4, 0, 35, 0, 11,
]));
// (module (import "env" "g" (global $g (mut externref)))
//         (func (export "get") (result externref) (global.get $g))
//         (func (export "set") (param externref) (global.set $g (local.get 0)))
//         (func (export "swap") (param externref) (result externref)
//             (global.get $g)
//             (global.set $g (local.get 0))))
const user = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 14, 3, 96, 0, 1, 111, 96, 1, 111, 0, 96, 1, 111, 1, 111,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 111, 1,
    3, 4, 3, 0, 1, 2,
    7, 20, 3, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1, 4, 115, 119, 97, 112, 0, 2,
    10, 22, 3, 4, 0, 35, 0, 11, 6, 0, 32, 0, 36, 0, 11, 8, 0, 35, 0, 32, 0, 36, 0, 11,
]));
// (module (import "env" "value" (global $value externref))
//         (global $g (export "g") (mut externref) (ref.null extern))
//         (global (export "constant") externref (global.get $value))
//         (func (export "get") (result externref) (global.get $g))
//         (func (export "set") (param externref) (global.set $g (local.get 0))))
const definer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 111, 96, 1, 111, 0,
    2, 14, 1, 3, 101, 110, 118, 5, 118, 97, 108, 117, 101, 3, 111, 0,
    3, 3, 2, 0, 1,
    6, 11, 2, 111, 1, 208, 111, 11, 111, 0, 35, 0, 11,
    7, 28, 4, 1, 103, 3, 1, 8, 99, 111, 110, 115, 116, 97, 110, 116, 3, 2, 3, 103, 101, 116, 0, 0, 3,
    115, 101, 116, 0, 1,
    10, 13, 2, 4, 0, 35, 1, 11, 6, 0, 32, 0, 36, 1, 11,
]));
const link = (module, g) => new Instance(module, { env: { g } }).exports;
const values = [ {}, [], () => 1, Symbol('s'), 'text', '', 7, -0, NaN, 2n ** 70n, true, false, null, undefined ];

for (const v of values) {
    const name = `${typeof v} ${String(v)}`;

    assert.is(link(reader, new Global({ value }, v)).get(), v, `immutable: ${name}`);
    assert.is(link(user, new Global({ value, mutable: true }, v)).get(), v, `mutable: ${name}`);
}

// JS and two instances use the same Global. Each of them writes to it.
{
    const g = new Global({ value, mutable: true }, values[0]);
    const a = link(user, g);
    const b = link(user, g);
    const writers = [
        v => {
            g.value = v;
        },
        v => a.set(v),
        v => b.swap(v),
    ];
    let previous = values[0];

    for (const v of values) {
        for (const write of writers) {
            write(v);
            assert.is(g.value, v, 'JS reads it');
            assert.is(a.get(), v, 'the first instance reads it');
            assert.is(b.get(), v, 'the second instance reads it');
        }

        assert.is(a.swap(previous), v, 'global.get gives the value from before global.set');
        assert.is(g.value, previous);
        g.value = v;
        previous = v;
    }

    // One that is imported later sees the current value.
    assert.is(link(user, g).get(), g.value);
}

// The Global of another module.
{
    const o = {};
    const a = new Instance(definer, { env: { value: new Global({ value }, o) } }).exports;
    const b = link(user, a.g);

    assert.is(link(reader, a.constant).get(), o, 'an immutable one');

    b.set(o);
    assert.is(a.get(), o, 'the exporter sees a write of the importer');
    assert.is(a.g.value, o);
    a.set('from the exporter');
    assert.is(b.get(), 'from the exporter');
    a.g.value = 'from JS';
    assert.is(a.get(), 'from JS');
    assert.is(b.get(), 'from JS');
}

// An immutable one is a copy: each instance keeps what it was given.
{
    const readers = values.map(v => link(reader, new Global({ value }, v)));

    readers.forEach(({ get }, i) => assert.is(get(), values[i]));
}
