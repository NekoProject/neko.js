// A module reads the function in a Global of type funcref that it imports, and can call it. It
// shares a mutable one with JS and with every other instance that imports it (NJS-380).

import assert from 'neko:assert';

const { Global, Instance } = WebAssembly;
const value = 'funcref';

// (module (type $number (func (result i32)))
//         (import "env" "g" (global $g funcref))
//         (table $t 1 funcref)
//         (func (export "get") (result funcref) (global.get $g))
//         (func (export "call") (result i32)
//             (table.set $t (i32.const 0) (global.get $g))
//             (call_indirect $t (type $number) (i32.const 0))))
const reader = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 0, 1, 112,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 112, 0,
    3, 3, 2, 1, 0,
    4, 4, 1, 112, 0, 1,
    7, 14, 2, 3, 103, 101, 116, 0, 0, 4, 99, 97, 108, 108, 0, 1,
    10, 20, 2, 4, 0, 35, 0, 11, 13, 0, 65, 0, 35, 0, 38, 0, 65, 0, 17, 0, 0, 11,
]));
// (module (type $number (func (result i32)))
//         (import "env" "g" (global $g (mut funcref)))
//         (import "env" "id" (global $id i32))
//         (table $t 1 funcref)
//         (func $own (export "own") (result i32) (global.get $id))
//         (func $hidden (result i32) (i32.add (global.get $id) (i32.const 1000)))
//         (elem declare func $hidden)
//         (func (export "get") (result funcref) (global.get $g))
//         (func (export "set") (param funcref) (global.set $g (local.get 0)))
//         (func (export "setOwn") (global.set $g (ref.func $own)))
//         (func (export "setHidden") (global.set $g (ref.func $hidden)))
//         (func (export "clear") (global.set $g (ref.null func)))
//         (func (export "call") (result i32)
//             (table.set $t (i32.const 0) (global.get $g))
//             (call_indirect $t (type $number) (i32.const 0))))
const user = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 16, 4, 96, 0, 1, 127, 96, 0, 1, 112, 96, 1, 112, 0, 96, 0, 0,
    2, 20, 2, 3, 101, 110, 118, 1, 103, 3, 112, 1, 3, 101, 110, 118, 2, 105, 100, 3, 127, 0,
    3, 9, 8, 0, 0, 1, 2, 3, 3, 3, 0,
    4, 4, 1, 112, 0, 1,
    7, 55, 7, 3, 111, 119, 110, 0, 0, 3, 103, 101, 116, 0, 2, 3, 115, 101, 116, 0, 3, 6, 115, 101, 116,
    79, 119, 110, 0, 4, 9, 115, 101, 116, 72, 105, 100, 100, 101, 110, 0, 5, 5, 99, 108, 101, 97, 114,
    0, 6, 4, 99, 97, 108, 108, 0, 7,
    9, 5, 1, 3, 0, 1, 1,
    10, 62, 8, 4, 0, 35, 1, 11, 8, 0, 35, 1, 65, 232, 7, 106, 11, 4, 0, 35, 0, 11, 6, 0, 32, 0, 36, 0,
    11, 6, 0, 210, 0, 36, 0, 11, 6, 0, 210, 1, 36, 0, 11, 6, 0, 208, 112, 36, 0, 11, 13, 0, 65, 0, 35,
    0, 38, 0, 65, 0, 17, 0, 0, 11,
]));
// (module (type $number (func (result i32)))
//         (table $t 1 funcref)
//         (func $f (export "f") (result i32) (i32.const 50))
//         (global $g (export "g") (mut funcref) (ref.func $f))
//         (global (export "constant") funcref (ref.func $f))
//         (func (export "get") (result funcref) (global.get $g))
//         (func (export "call") (result i32)
//             (table.set $t (i32.const 0) (global.get $g))
//             (call_indirect $t (type $number) (i32.const 0))))
const definer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 0, 1, 112,
    3, 4, 3, 0, 1, 0,
    4, 4, 1, 112, 0, 1,
    6, 11, 2, 112, 1, 210, 0, 11, 112, 0, 210, 0, 11,
    7, 33, 5, 1, 102, 0, 0, 1, 103, 3, 0, 8, 99, 111, 110, 115, 116, 97, 110, 116, 3, 1, 3, 103, 101,
    116, 0, 1, 4, 99, 97, 108, 108, 0, 2,
    10, 25, 3, 4, 0, 65, 50, 11, 4, 0, 35, 0, 11, 13, 0, 65, 0, 35, 0, 38, 0, 65, 0, 17, 0, 0, 11,
]));
let ids = 0;
const newUser = g => new Instance(user, { env: { g, id: ++ids } }).exports;
const newReader = g => new Instance(reader, { env: { g } }).exports;
const newGlobal = (f, mutable = true) => new Global({ value, mutable }, f);
const { f } = new Instance(definer).exports;

// Of a function and of null.
{
    const { get, call } = newReader(newGlobal(f, false));

    assert.is(get(), f);
    assert.eq(call(), 50);

    const none = newReader(newGlobal(null, false));

    assert.is(none.get(), null);
    assert.throws(() => none.call(), WebAssembly.RuntimeError, 'null cannot be called');
}

// JS and two instances use the same Global. Each of them writes to it.
{
    const g = newGlobal(f);
    const a = newUser(g);
    const b = newUser(g);
    const all = (fn, result, message) => {
        assert.is(g.value, fn, `${message}: JS`);
        assert.is(a.get(), fn, `${message}: the first instance`);
        assert.is(b.get(), fn, `${message}: the second instance`);

        for (const { call } of [ a, b ]) {
            if (fn) {
                assert.eq(call(), result, message);
            } else {
                assert.throws(call, WebAssembly.RuntimeError, message);
            }
        }
    };

    all(f, 50, 'the first value');
    a.setOwn();
    all(a.own, 1, 'the first instance has stored its own function');
    b.setOwn();
    all(b.own, 2, 'the second instance has');
    g.value = a.own;
    all(a.own, 1, 'JS has stored a function');
    b.set(f);
    all(f, 50, 'an instance has stored a function of another one');
    b.clear();
    all(null, 0, 'an instance has stored null');
    g.value = b.own;
    g.value = null;
    all(null, 0, 'JS has stored null');

    // JS hasn't seen this function before. It is the same one each time.
    a.setHidden();
    all(g.value, 1001, 'a function that is not exported');
    assert.eq(g.value(), 1001);
}

// The Global of another module.
{
    const a = new Instance(definer).exports;
    const b = newUser(a.g);
    const c = newReader(a.constant);

    assert.is(c.get(), a.f, 'an immutable one');
    assert.eq(c.call(), 50);
    assert.is(b.get(), a.f, 'the importer sees the function of the exporter');
    assert.eq(b.call(), 50);
    b.setOwn();
    assert.is(a.g.value, b.own);
    assert.is(a.get(), b.own, 'the exporter sees the function of the importer');
    assert.eq(a.call(), b.own());
    a.g.value = f;
    assert.is(a.get(), f);
    assert.is(b.get(), f, 'both see the one that JS stored');
}
