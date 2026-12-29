// A module can use the reference in an immutable Global that it imports as the first value of its
// own globals, and in its element segments (NJS-380).

import assert from 'neko:assert';

const { Global, Instance, LinkError, Table } = WebAssembly;

// (module (import "env" "value" (global $value externref))
//         (import "env" "func" (global $func funcref))
//         (table $values (export "values") 4 externref)
//         (table $funcs (export "funcs") 4 funcref)
//         (global (export "valueCopy") externref (global.get $value))
//         (global $ownValue (export "ownValue") (mut externref) (global.get $value))
//         (global (export "funcCopy") funcref (global.get $func))
//         (global $ownFunc (export "ownFunc") (mut funcref) (global.get $func))
//         (func $f (export "f") (result i32) (i32.const 1))
//         (elem (table $values) (i32.const 1) externref (global.get $value) (ref.null extern))
//         (elem (table $funcs) (i32.const 1) funcref (global.get $func) (ref.func $f))
//         (elem $moreValues externref (ref.null extern) (global.get $value))
//         (elem $moreFuncs funcref (ref.null func) (global.get $func))
//         (func (export "init")
//             (table.init $values $moreValues (i32.const 2) (i32.const 0) (i32.const 2))
//             (table.init $funcs $moreFuncs (i32.const 2) (i32.const 0) (i32.const 2)))
//         (func (export "reset")
//             (global.set $ownValue (global.get $value))
//             (global.set $ownFunc (global.get $func))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 26, 2, 3, 101, 110, 118, 5, 118, 97, 108, 117, 101, 3, 111, 0, 3, 101, 110, 118, 4, 102, 117,
    110, 99, 3, 112, 0,
    3, 4, 3, 0, 1, 1,
    4, 7, 2, 111, 0, 4, 112, 0, 4,
    6, 21, 4, 111, 0, 35, 0, 11, 111, 1, 35, 0, 11, 112, 0, 35, 1, 11, 112, 1, 35, 1, 11,
    7, 81, 9, 6, 118, 97, 108, 117, 101, 115, 1, 0, 5, 102, 117, 110, 99, 115, 1, 1, 9, 118, 97, 108,
    117, 101, 67, 111, 112, 121, 3, 2, 8, 111, 119, 110, 86, 97, 108, 117, 101, 3, 3, 8, 102, 117, 110,
    99, 67, 111, 112, 121, 3, 4, 7, 111, 119, 110, 70, 117, 110, 99, 3, 5, 1, 102, 0, 0, 4, 105, 110,
    105, 116, 0, 1, 5, 114, 101, 115, 101, 116, 0, 2,
    9, 45, 4, 6, 0, 65, 1, 11, 111, 2, 35, 0, 11, 208, 111, 11, 6, 1, 65, 1, 11, 112, 2, 35, 1, 11, 210,
    0, 11, 5, 111, 2, 208, 111, 11, 35, 0, 11, 5, 112, 2, 208, 112, 11, 35, 1, 11,
    10, 40, 3, 4, 0, 65, 1, 11, 22, 0, 65, 2, 65, 0, 65, 2, 252, 12, 2, 0, 65, 2, 65, 0, 65, 2, 252, 12,
    3, 1, 11, 10, 0, 35, 0, 36, 3, 35, 1, 36, 5, 11,
]));
// (module (func (export "f") (result i32) (i32.const 5)))
const definer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 2, 1, 0,
    7, 5, 1, 1, 102, 0, 0,
    10, 6, 1, 4, 0, 65, 5, 11,
]));
const has = (table, values, message) => values.forEach((v, i) => assert.is(table.get(i), v, `${message}: ${i}`));

function check({ exports, value, func }) {
    const { values, funcs, valueCopy, ownValue, funcCopy, ownFunc, f, init, reset } = exports;

    assert.is(valueCopy.value, value);
    assert.is(ownValue.value, value);
    assert.is(funcCopy.value, func);
    assert.is(ownFunc.value, func);
    has(values, [ null, value, null, null ], 'elem');
    has(funcs, [ null, func, f, null ], 'elem');

    init();
    has(values, [ null, value, null, value ], 'table.init');
    has(funcs, [ null, func, null, func ], 'table.init');

    ownValue.value = 'another';
    ownFunc.value = null;
    assert.is(valueCopy.value, value, 'each global has a value of its own');
    assert.is(funcCopy.value, func);
    reset();
    assert.is(ownValue.value, value);
    assert.is(ownFunc.value, func);
}

// All at once, so that one instance of the module can't get what another one was given.
const cases = [ {}, 'text', null, undefined, 3 ].map((value, i) => {
    const func = i % 2 ? new Instance(definer).exports.f : null;
    // Alternately with a Global and without.
    const env = i > 2 ? { value, func } : {
        value: new Global({ value: 'externref' }, value),
        func: new Global({ value: 'funcref' }, func),
    };

    return { exports: new Instance(module, { env }).exports, value, func };
});

cases.forEach(check);

// The first element segment fits into the table, but the second one doesn't. As in Node.js,
// what the first one has written stays, although there is no instance.
// (module (import "env" "value" (global $value externref))
//         (import "env" "func" (global $func funcref))
//         (import "env" "values" (table $values 1 externref))
//         (import "env" "funcs" (table $funcs 1 funcref))
//         (func $f (result i32) (i32.const 1))
//         (elem (table $values) (i32.const 0) externref (global.get $value))
//         (elem (table $funcs) (i32.const 0) funcref (global.get $func))
//         (elem (table $funcs) (i32.const 1) funcref (global.get $func)))
const failing = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 55, 4, 3, 101, 110, 118, 5, 118, 97, 108, 117, 101, 3, 111, 0, 3, 101, 110, 118, 4, 102, 117,
    110, 99, 3, 112, 0, 3, 101, 110, 118, 6, 118, 97, 108, 117, 101, 115, 1, 111, 0, 1, 3, 101, 110,
    118, 5, 102, 117, 110, 99, 115, 1, 112, 0, 1,
    3, 2, 1, 0,
    9, 31, 3, 6, 0, 65, 0, 11, 111, 1, 35, 0, 11, 6, 1, 65, 0, 11, 112, 1, 35, 1, 11, 6, 1, 65, 1, 11,
    112, 1, 35, 1, 11,
    10, 6, 1, 4, 0, 65, 1, 11,
]));
{
    const value = {};
    const { f } = new Instance(definer).exports;
    const values = new Table({ element: 'externref', initial: 1 });
    const funcs = new Table({ element: 'anyfunc', initial: 1 });

    assert.throws(() => new Instance(failing, { env: { value, func: f, values, funcs } }));
    assert.is(values.get(0), value);
    assert.is(funcs.get(0), f);
    assert.eq(funcs.get(0)(), 5);

    // Nothing is written if an import is missing.
    values.set(0, null);
    funcs.set(0, null);
    assert.throws(() => new Instance(failing, { env: { value, func: 1, values, funcs } }), LinkError);
    assert.is(values.get(0), null);
    assert.is(funcs.get(0), null);
}
