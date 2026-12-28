// If an element or data segment of a module doesn't fit, there is no instance, and a table
// that it would have imported has none of its functions (NJS-89).
//
// Node.js differs: it throws a RuntimeError, and keeps the functions of earlier segments.

import assert from 'neko:assert';

const { Instance, LinkError, Memory, Table } = WebAssembly;

// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 3 funcref))
//         (func $f (type $number) (i32.const 1))
//         (elem (table $t) (i32.const 0) func $f $f)
//         (elem (table $t) (i32.const 2) func $f $f))
const elements = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 3,
    3, 2, 1, 0,
    9, 19, 2, 2, 0, 65, 0, 11, 0, 2, 0, 0, 2, 0, 65, 2, 11, 0, 2, 0, 0,
    10, 6, 1, 4, 0, 65, 1, 11,
]));
// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 3 funcref))
//         (import "env" "m" (memory 1))
//         (func $f (type $number) (i32.const 1))
//         (elem (table $t) (i32.const 0) func $f $f)
//         (data (i32.const 65535) "ab"))
const data = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 20, 2, 3, 101, 110, 118, 1, 116, 1, 112, 0, 3, 3, 101, 110, 118, 1, 109, 2, 0, 1,
    3, 2, 1, 0,
    9, 10, 1, 2, 0, 65, 0, 11, 0, 2, 0, 0,
    10, 6, 1, 4, 0, 65, 1, 11,
    11, 10, 1, 0, 65, 255, 255, 3, 11, 2, 97, 98,
]));
// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 3 funcref))
//         (func $f (type $number) (i32.const 2))
//         (elem (table $t) (i32.const 0) func $f)
//         (func (export "call") (param i32) (result i32)
//             (call_indirect $t (type $number) (local.get 0))))
const works = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 10, 2, 96, 0, 1, 127, 96, 1, 127, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 3,
    3, 3, 2, 0, 1,
    7, 8, 1, 4, 99, 97, 108, 108, 0, 1,
    9, 9, 1, 2, 0, 65, 0, 11, 0, 1, 0,
    10, 14, 2, 4, 0, 65, 2, 11, 7, 0, 32, 0, 17, 0, 0, 11,
]));

const { call } = new Instance(works, { env: { t: new Table({ element: 'anyfunc', initial: 3 }) } }).exports;

for (const [ name, module ] of Object.entries({ elements, data })) {
    const t = new Table({ element: 'anyfunc', initial: 3 });

    t.set(1, call);
    t.set(2, call);

    for (let i = 0; i < 3; i++) {
        assert.throws(() => new Instance(module, { env: { t, m: new Memory({ initial: 1 }) } }), LinkError, name);
        assert.is(t.get(0), null, `${name}: no function of the instance is left`);
        assert.is(t.get(2), call, `${name}: other functions stay`);
    }

    assert.eq(t.length, 3);

    // The next instance can get the numbers that the failed one had for its functions.
    const instance = new Instance(works, { env: { t } });

    assert.eq([ instance.exports.call(0), t.get(0)() ], [ 2, 2 ], `${name}: the table can still be used`);
    t.grow(1000);
    assert.eq(instance.exports.call(0), 2);
}

{
    const t = new Table({ element: 'anyfunc', initial: 4 });

    new Instance(elements, { env: { t } });
    assert.eq(t.get(3)(), 1, 'the module works with a table that is long enough');
}
