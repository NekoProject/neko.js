// A function of one instance that another one imports stays the same object for JS, whether
// it is exported again or read from a table or a global (NJS-385).

import assert from 'neko:assert';

const { Global, Instance, Table } = WebAssembly;

// (module (table (export "t") 1 funcref)
//         (func (export "f") (result i32) (i32.const 7))
//         (func $hidden (result i32) (i32.const 8))
//         (elem (i32.const 0) func $hidden))
const definer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 3, 2, 0, 0,
    4, 4, 1, 112, 0, 1,
    7, 9, 2, 1, 116, 1, 0, 1, 102, 0, 0,
    9, 7, 1, 0, 65, 0, 11, 1, 1,
    10, 11, 2, 4, 0, 65, 7, 11, 4, 0, 65, 8, 11,
]));

// (module (import "env" "js" (func $js (result i32)))
//         (import "env" "f" (func $f (result i32)))
//         (import "env" "g" (func $g (result i32)))
//         (table (export "t") 4 funcref)
//         (global (export "global") funcref (ref.func $f))
//         (func $own (export "own") (result i32) (i32.add (call $js) (call $f)))
//         (elem (i32.const 0) func $js $f $g $own)
//         (export "js" (func $js))
//         (export "f" (func $f))
//         (export "f2" (func $f))
//         (export "g" (func $g)))
const importer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 26, 3, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 1, 102, 0, 0, 3, 101, 110, 118, 1,
    103, 0, 0,
    3, 2, 1, 0,
    4, 4, 1, 112, 0, 4,
    6, 6, 1, 112, 0, 210, 1, 11,
    7, 38, 7, 1, 116, 1, 0, 6, 103, 108, 111, 98, 97, 108, 3, 0, 3, 111, 119, 110, 0, 3, 2, 106, 115, 0,
    0, 1, 102, 0, 1, 2, 102, 50, 0, 1, 1, 103, 0, 2,
    9, 10, 1, 0, 65, 0, 11, 4, 0, 1, 2, 3,
    10, 9, 1, 7, 0, 16, 0, 16, 1, 106, 11,
]));

const js = () => 30;

{
    const { f, t } = new Instance(definer).exports;
    const hidden = t.get(0);
    const exports = new Instance(importer, { env: { js, f, g: hidden } }).exports;

    assert.is(exports.f, f, 'an imported function that is exported again');
    assert.is(exports.f2, f, 'under every name');
    assert.is(exports.t.get(1), f, 'in a table');
    assert.is(exports.global.value, f, 'in a global');
    assert.is(exports.g, hidden, 'a function that its own instance does not export');
    assert.is(exports.t.get(2), hidden);

    assert.is(exports.t.get(3), exports.own, 'the functions of the module itself');
    assert.eq([ 0, 1, 2, 3 ].map(i => exports.t.get(i)()), [ 30, 7, 8, 37 ], 'they can be called');

    // JS can store it like any other function of the first instance.
    exports.t.set(0, exports.f);
    assert.is(exports.t.get(0), f);
    assert.is(new Table({ element: 'anyfunc', initial: 1 }, exports.f).get(0), f);
    assert.is(new Global({ value: 'funcref' }, exports.g).value, hidden);
}

{
    const { f } = new Instance(definer).exports;
    const other = new Instance(definer).exports;
    const exports = new Instance(importer, { env: { js, f, g: f } }).exports;
    const next = new Instance(importer, { env: { js: exports.js, f: exports.g, g: other.f } }).exports;

    assert.is(exports.g, f, 'one function for two imports');
    assert.is(next.f, f, 'through several instances');
    assert.is(next.g, other.f);
    assert.isNot(next.g, f, 'each instance of a module has functions of its own');

    // A JS function becomes a function of the instance that imports it first.
    assert.isNot(exports.js, js);
    assert.is(exports.js, exports.t.get(0));
    assert.is(next.js, exports.js);
    assert.is(next.t.get(0), exports.js);
}

// (module (import "env" "t" (table $t 1 funcref))
//         (import "env" "f" (func $f (result i32)))
//         (import "env" "js" (func $js))
//         (func $start (call $js))
//         (elem (table $t) (i32.const 0) func $f)
//         (start $start))
const starts = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 28, 3, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1, 3, 101, 110, 118, 1, 102, 0, 0, 3, 101, 110, 118,
    2, 106, 115, 0, 1,
    3, 2, 1, 1,
    8, 1, 2,
    9, 9, 1, 2, 0, 65, 0, 11, 0, 1, 0,
    10, 6, 1, 4, 0, 16, 1, 11,
]));

{
    const { f } = new Instance(definer).exports;
    const t = new Table({ element: 'anyfunc', initial: 1 });
    let seen;

    new Instance(starts, { env: { t, f, js: () => {
        seen = t.get(0);
    } } });
    assert.is(seen, f, 'while the start function is running');
    assert.is(t.get(0), f);
}

{
    const { f } = new Instance(definer).exports;
    const t = new Table({ element: 'anyfunc', initial: 1 });

    assert.throws(() => new Instance(starts, { env: { t, f, js: () => {
        throw new SyntaxError('from JS');
    } } }), SyntaxError);
    assert.is(t.get(0), f, 'also if the start function fails');
    assert.eq(t.get(0)(), 7);
}
