// Every way in which a module can get a funcref gives it a function that somebody meant, or
// null. Some of them used to give it a number that nobody had set, which stood for one of the
// module's own functions, and would now stand for one of any instance (NJS-89).

import assert from 'neko:assert';

const { Global, Instance, RuntimeError } = WebAssembly;
const type = 'funcref';

// (module (type $give (func (result funcref)))
//         (import "env" "constant" (global $constant funcref))
//         (import "env" "variable" (global $variable (mut funcref)))
//         (import "env" "give" (func $give (type $give)))
//         (table $t (export "t") 8 funcref)
//         (table $values (export "values") 1 externref)
//         (global $copy (export "copy") funcref (global.get $constant))
//         (global $null (export "null") funcref (ref.null func))
//         (global $own (export "own") funcref (ref.func $f))
//         (func $f (export "f") (result i32) (i32.const 1))
//         (elem (table $t) (i32.const 0) funcref
//             (global.get $constant) (ref.null func) (ref.func $f))
//         (elem (table $values) (i32.const 0) externref (ref.null extern))
//         (elem $segment funcref (global.get $constant) (ref.null func) (ref.func $f))
//         (func (export "init")
//             (table.init $t $segment (i32.const 3) (i32.const 0) (i32.const 3)))
//         (func (export "globals")
//             (table.set $t (i32.const 6) (global.get $constant))
//             (table.set $t (i32.const 7) (global.get $variable)))
//         (func (export "argument") (param funcref) (table.set $t (i32.const 7) (local.get 0)))
//         (func (export "second") (param i32 funcref) (table.set $t (i32.const 7) (local.get 1)))
//         (func (export "result") (table.set $t (i32.const 7) (call $give))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 21, 5, 96, 0, 1, 112, 96, 0, 1, 127, 96, 0, 0, 96, 1, 112, 0, 96, 2, 127, 112, 0,
    2, 44, 3, 3, 101, 110, 118, 8, 99, 111, 110, 115, 116, 97, 110, 116, 3, 112, 0, 3, 101, 110, 118, 8,
    118, 97, 114, 105, 97, 98, 108, 101, 3, 112, 1, 3, 101, 110, 118, 4, 103, 105, 118, 101, 0, 0,
    3, 7, 6, 1, 2, 2, 3, 4, 2,
    4, 7, 2, 112, 0, 8, 111, 0, 1,
    6, 16, 3, 112, 0, 35, 0, 11, 112, 0, 208, 112, 11, 112, 0, 210, 1, 11,
    7, 84, 11, 1, 116, 1, 0, 6, 118, 97, 108, 117, 101, 115, 1, 1, 4, 99, 111, 112, 121, 3, 2, 4, 110,
    117, 108, 108, 3, 3, 3, 111, 119, 110, 3, 4, 1, 102, 0, 1, 4, 105, 110, 105, 116, 0, 2, 7, 103, 108,
    111, 98, 97, 108, 115, 0, 3, 8, 97, 114, 103, 117, 109, 101, 110, 116, 0, 4, 6, 115, 101, 99, 111,
    110, 100, 0, 5, 6, 114, 101, 115, 117, 108, 116, 0, 6,
    9, 39, 3, 6, 0, 65, 0, 11, 112, 3, 35, 0, 11, 208, 112, 11, 210, 1, 11, 6, 1, 65, 0, 11, 111, 1,
    208, 111, 11, 5, 112, 3, 35, 0, 11, 208, 112, 11, 210, 1, 11,
    10, 61, 6, 4, 0, 65, 1, 11, 12, 0, 65, 3, 65, 0, 65, 3, 252, 12, 2, 0, 11, 14, 0, 65, 6, 35, 0, 38,
    0, 65, 7, 35, 1, 38, 0, 11, 8, 0, 65, 7, 32, 0, 38, 0, 11, 8, 0, 65, 7, 32, 1, 38, 0, 11, 8, 0, 65,
    7, 16, 0, 38, 0, 11,
]));
// (module (func (export "f0") (result i32) (i32.const 100))
//         (func (export "f1") (result i32) (i32.const 101)))
const unrelated = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 3, 2, 0, 0,
    7, 11, 2, 2, 102, 48, 0, 0, 2, 102, 49, 0, 1,
    10, 13, 2, 5, 0, 65, 228, 0, 11, 5, 0, 65, 229, 0, 11,
]));

function check(when) {
    const { f0 } = new Instance(unrelated).exports;

    // The module doesn't get the value of an imported Global of a reference type yet, so it reads
    // null, whatever the value is. Node.js passes the function: NJS-380.
    for (const value of [ null, f0 ]) {
        const message = `${when}, a Global of ${value ? 'a function' : 'null'}`;
        const { t, values, f, init, globals, argument, second, result, ...rest } = new Instance(module, { env: {
            constant: new Global({ value: type }, value),
            variable: new Global({ value: type, mutable: true }, value),
            give: () => null,
        } }).exports;
        const elements = () => Array.from({ length: t.length }, (_, i) => t.get(i));

        assert.eq(elements(), [ null, null, f, null, null, null, null, null ], `${message}: elem`);
        init();
        assert.eq(elements(), [ null, null, f, null, null, f, null, null ], `${message}: table.init`);
        t.set(6, f);
        t.set(7, f);
        globals();
        assert.eq(elements(), [ null, null, f, null, null, f, null, null ], `${message}: global.get`);
        assert.is(rest.copy.value, null, `${message}: a global that starts with it`);
        assert.is(rest.null.value, null, `${message}: ref.null`);
        assert.is(rest.own.value, f, `${message}: ref.func`);
        assert.is(values.get(0), null, `${message}: externref`);

        t.set(7, f);
        assert.throws(() => argument(), TypeError, `${message}: an argument that is missing`);
        assert.throws(() => second(1), TypeError, `${message}: the second one`);
        assert.is(t.get(7), f, 'the function has not run');

        // Imported JS functions can't return references: a limitation of ours.
        assert.throws(() => result(), RuntimeError, `${message}: the result of a JS function`);
        assert.is(t.get(7), f);
    }
}

// The first instances of the program have the lowest numbers. One goes away and the other one
// stays, so that nobody gets the numbers of the first one.
let first = new Instance(unrelated).exports;
const second = new Instance(unrelated).exports;

check('unrelated instances');
assert.eq(first.f0(), 100);
first = null;
neko.engine.gc.run();
await new Promise(resolve => setTimeout(resolve, 0));
neko.engine.gc.run();
check('one of them is gone');
assert.eq(second.f1(), 101);
