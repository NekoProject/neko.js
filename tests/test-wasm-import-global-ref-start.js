// A start function reads and writes the Globals of reference types that the module imports. JS that
// it calls sees what it wrote, and the other way round, also if the start function fails
// (NJS-380).

import assert from 'neko:assert';

const { Global, Instance } = WebAssembly;

// (module (type $number (func (result i32)))
//         (import "env" "js" (func $js))
//         (import "env" "value" (global $value (mut externref)))
//         (import "env" "func" (global $func (mut funcref)))
//         (import "env" "constant" (global $constant externref))
//         (import "env" "result" (global $result (mut i32)))
//         (table $t 1 funcref)
//         (func $own (export "own") (result i32) (i32.const 11))
//         (export "value" (global $value))
//         (func $start
//             (global.set $value (global.get $constant))
//             (global.set $func (ref.func $own))
//             (call $js)
//             (table.set $t (i32.const 0) (global.get $func))
//             (global.set $result (call_indirect $t (type $number) (i32.const 0)))
//             (global.set $value (ref.null extern)))
//         (start $start))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 65, 5, 3, 101, 110, 118, 2, 106, 115, 0, 1, 3, 101, 110, 118, 5, 118, 97, 108, 117, 101, 3, 111,
    1, 3, 101, 110, 118, 4, 102, 117, 110, 99, 3, 112, 1, 3, 101, 110, 118, 8, 99, 111, 110, 115, 116,
    97, 110, 116, 3, 111, 0, 3, 101, 110, 118, 6, 114, 101, 115, 117, 108, 116, 3, 127, 1,
    3, 3, 2, 0, 1,
    4, 4, 1, 112, 0, 1,
    7, 15, 2, 3, 111, 119, 110, 0, 1, 5, 118, 97, 108, 117, 101, 3, 0,
    8, 1, 2,
    10, 36, 2, 4, 0, 65, 11, 11, 29, 0, 35, 2, 36, 0, 210, 1, 36, 1, 16, 0, 65, 0, 35, 1, 38, 0, 65, 0,
    17, 0, 0, 36, 3, 208, 111, 36, 0, 11,
]));
// (module (func (export "f") (result i32) (i32.const 22)))
const definer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 2, 1, 0,
    7, 5, 1, 1, 102, 0, 0,
    10, 6, 1, 4, 0, 65, 22, 11,
]));
const { f } = new Instance(definer).exports;
const newGlobals = () => ({
    value: new Global({ value: 'externref', mutable: true }, 'before'),
    func: new Global({ value: 'funcref', mutable: true }),
    result: new Global({ value: 'i32', mutable: true }),
});

// JS sees what the start function wrote, and writes itself.
{
    const globals = newGlobals();
    const constant = {};
    let seen;
    const { own, value } = new Instance(module, { env: { ...globals, constant, js() {
        seen = { value: globals.value.value, func: globals.func.value, result: globals.func.value() };
        globals.func.value = f;
        neko.engine.gc.run();
    } } }).exports;

    assert.is(value, globals.value);
    assert.is(seen.value, constant);
    assert.is(seen.func, own, 'the function that the module exports later');
    assert.eq(seen.result, 11);
    assert.eq(globals.result.value, 22, 'the start function calls the function that JS stored');
    assert.is(globals.func.value, f);
    assert.is(globals.value.value, null);
}

// What it wrote before it failed stays, and the function in the Global still works.
{
    const globals = newGlobals();
    const constant = {};
    const error = new RangeError('from js');

    try {
        new Instance(module, { env: { ...globals, constant, js() {
            throw error;
        } } });
        assert.fail('should have thrown');
    } catch (e) {
        assert.is(e, error);
    }

    neko.engine.gc.run();
    assert.is(globals.value.value, constant);
    assert.eq(globals.func.value(), 11, 'a function of the instance that failed');
}

// The JS function instantiates the same module again, with other values.
{
    const outer = newGlobals();
    const inner = newGlobals();
    const constant = {};

    new Instance(module, { env: { ...outer, constant, js() {
        new Instance(module, { env: { ...inner, constant: 'inner', js() {
            assert.is(inner.value.value, 'inner');
            assert.is(outer.value.value, constant);
            inner.func.value = f;
        } } });
        assert.is(outer.value.value, constant, 'the outer instance has its own Globals');
    } } });
    assert.eq(outer.result.value, 11);
    assert.eq(inner.result.value, 22);
}
