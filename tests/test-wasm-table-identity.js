// A table of a module is one Table object in JS, and a function in it is always the same
// function object (NJS-89).

import assert from 'neko:assert';

// (module (import "env" "t" (table $t 1 funcref))
//         (table $own 1 funcref)
//         (export "a" (table $t))
//         (export "b" (table $t))
//         (export "c" (table $own)))
const reexport = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    4, 4, 1, 112, 0, 1,
    7, 13, 3, 1, 97, 1, 0, 1, 98, 1, 0, 1, 99, 1, 1,
]));

{
    const t = new WebAssembly.Table({ element: 'anyfunc', initial: 1 });
    const first = new WebAssembly.Instance(reexport, { env: { t } }).exports;
    const second = new WebAssembly.Instance(reexport, { env: { t } }).exports;

    assert.is(first.a, t, 'an imported table that is exported again');
    assert.is(first.b, t);
    assert.is(second.a, t, 'also by another instance');
    assert.isNot(first.c, t);
    assert.isNot(first.c, second.c, 'instances have tables of their own');
}

// (module (table $t 3 funcref)
//         (export "a" (table $t))
//         (export "b" (table $t))
//         (func $exported (export "exported") (result i32) (i32.const 1))
//         (func $hidden (result i32) (i32.const 2))
//         (elem (table $t) (i32.const 0) func $hidden $exported $hidden))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 3, 2, 0, 0,
    4, 4, 1, 112, 0, 3,
    7, 20, 3, 8, 101, 120, 112, 111, 114, 116, 101, 100, 0, 0, 1, 97, 1, 0, 1, 98, 1, 0,
    9, 11, 1, 2, 0, 65, 0, 11, 0, 3, 1, 0, 1,
    10, 11, 2, 4, 0, 65, 1, 11, 4, 0, 65, 2, 11,
]));

{
    const { a, b, exported } = new WebAssembly.Instance(module).exports;
    const other = new WebAssembly.Instance(module).exports;

    assert.ok(a instanceof WebAssembly.Table);
    assert.is(a, b, 'a table that is exported under two names');
    assert.is(a.get(1), exported, 'an exported function');
    assert.is(a.get(0), a.get(2), 'a function that is not exported');
    assert.eq(a.get(0)(), 2);
    assert.isNot(a.get(0), other.a.get(0), 'instances have functions of their own');

    // Through the tables of others
    const t = new WebAssembly.Table({ element: 'anyfunc', initial: 1 }, a.get(0));

    assert.is(t.get(0), a.get(0));
    other.a.set(2, exported);
    assert.is(other.a.get(2), exported);
    other.a.set(2, a.get(0));
    assert.is(other.a.get(2), a.get(0));
}
