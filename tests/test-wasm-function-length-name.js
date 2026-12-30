// The length of a WebAssembly function is the number of its parameters, and its name is its
// index in the instance that defines it, however JS gets the function (NJS-544).

import assert from 'neko:assert';

// (module (import "env" "f" (func $f (param i32 i32)))
//         (table (export "t") 5 funcref)
//         (func $a (export "a") (export "a2") (param i32 i64 i32))
//         (func $b (param i32 i32))
//         (func $c (export "c") (param externref funcref) (result funcref) (ref.null func))
//         (func $d (param funcref))
//         (elem (i32.const 0) func $f $a $b $c $d)
//         (export "f" (func $f)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 22, 4, 96, 2, 127, 127, 0, 96, 3, 127, 126, 127, 0, 96, 2, 111, 112, 1, 112, 96, 1, 112, 0,
    2, 9, 1, 3, 101, 110, 118, 1, 102, 0, 0,
    3, 5, 4, 1, 0, 2, 3,
    4, 4, 1, 112, 0, 5,
    7, 22, 5, 1, 116, 1, 0, 1, 97, 0, 1, 2, 97, 50, 0, 1, 1, 99, 0, 3, 1, 102, 0, 0,
    9, 11, 1, 0, 65, 0, 11, 5, 0, 1, 2, 3, 4,
    10, 15, 4, 2, 0, 11, 2, 0, 11, 4, 0, 208, 112, 11, 2, 0, 11,
]));

function check(fn, length, name) {
    const attributes = { writable: false, enumerable: false, configurable: true };

    assert.eq(Object.getOwnPropertyDescriptor(fn, 'length'), { value: length, ...attributes });
    assert.eq(Object.getOwnPropertyDescriptor(fn, 'name'), { value: name, ...attributes });
}

function js(one, two, three, four) {}

const first = new WebAssembly.Instance(module, { env: { f: js } }).exports;

check(first.a, 3, '1');
check(first.a2, 3, '1');
check(first.c, 2, '3');

// Functions that are not exported.
check(first.t.get(2), 2, '2');
check(first.t.get(4), 1, '4');

// The module declares the type of a JS function that it imports.
check(first.f, 2, '0');
check(js, 4, 'js');

// A function of another instance keeps what it has there, although it is the first one here.
const second = new WebAssembly.Instance(module, { env: { f: first.t.get(2) } }).exports;

check(second.f, 2, '2');
