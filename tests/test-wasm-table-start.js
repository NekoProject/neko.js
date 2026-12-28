// The functions of an instance work while its start function is running, and also if that
// fails: they can be in a table by then (NJS-89).

import assert from 'neko:assert';

const { Instance, RuntimeError, Table } = WebAssembly;
const newTable = () => new Table({ element: 'anyfunc', initial: 2 });

// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 1 funcref))
//         (import "env" "js" (func $js))
//         (memory 1)
//         (func $f (export "f") (type $number) (i32.load8_u (i32.const 0)))
//         (elem (table $t) (i32.const 0) func $f)
//         (func $start
//             (i32.store8 (i32.const 0) (i32.const 42))
//             (call $js)
//             (i32.store8 (i32.const 0) (i32.const 43)))
//         (start $start))
const callsJS = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 20, 2, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1, 3, 101, 110, 118, 2, 106, 115, 0, 1,
    3, 3, 2, 0, 1,
    5, 3, 1, 0, 1,
    7, 5, 1, 1, 102, 0, 1,
    8, 1, 2,
    9, 9, 1, 2, 0, 65, 0, 11, 0, 1, 1,
    10, 28, 2, 7, 0, 65, 0, 45, 0, 0, 11, 18, 0, 65, 0, 65, 42, 58, 0, 0, 16, 0, 65, 0, 65, 43, 58, 0,
    0, 11,
]));

{
    const t = newTable();
    let f;
    const instance = new Instance(callsJS, { env: { t, js: () => {
        f = t.get(0);
        assert.eq(f(), 42, 'JS calls the instance while its start function is running');
    } } });

    assert.is(instance.exports.f, f, 'JS has seen the same function before it was exported');
    assert.is(t.get(0), f);
    assert.eq(f(), 43);
}

{
    const t = newTable();
    const error = new SyntaxError('from JS');

    try {
        new Instance(callsJS, { env: { t, js: () => {
            throw error;
        } } });
        assert.fail('unreachable');
    } catch (e) {
        assert.is(e, error, 'the start function calls JS, which throws');
    }

    neko.engine.gc.run();
    assert.eq(t.get(0)(), 42, 'the function works');
    t.grow(1000);
    assert.eq(t.get(0)(), 42, 'also after the table has moved');
}

// The instance that JS creates in the start function must not get the table of this one.
{
    const outer = newTable();
    const inner = newTable();
    let nested;

    new Instance(callsJS, { env: { t: outer, js: () => {
        nested = new Instance(callsJS, { env: { t: inner, js: () => {} } });
    } } });
    assert.is(inner.get(0), nested.exports.f);
    assert.isNot(outer.get(0), nested.exports.f);
    assert.eq([ outer.get(0)(), inner.get(0)() ], [ 43, 43 ]);
}

// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 2 funcref))
//         (func $f (type $number) (i32.const 1))
//         (func $g (type $number) (call_indirect $t (type $number) (i32.const 0)))
//         (elem declare func $g)
//         (elem (table $t) (i32.const 0) func $f)
//         (func $start
//             (table.set $t (i32.const 1) (ref.func $g))
//             (unreachable))
//         (start $start))
const traps = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 2,
    3, 4, 3, 0, 0, 1,
    8, 1, 2,
    9, 13, 2, 3, 0, 1, 1, 2, 0, 65, 0, 11, 0, 1, 0,
    10, 24, 3, 4, 0, 65, 1, 11, 7, 0, 65, 0, 17, 0, 0, 11, 9, 0, 65, 1, 210, 1, 38, 0, 0, 11,
]));

{
    const t = newTable();

    assert.throws(() => new Instance(traps, { env: { t } }), RuntimeError, 'the start function traps');
    neko.engine.gc.run();
    assert.eq([ t.get(0)(), t.get(1)() ], [ 1, 1 ], 'the functions work');
    assert.is(t.get(0), t.get(0));

    // Their instance is still there for the module, too.
    const other = newTable();

    t.set(0, new Instance(callsJS, { env: { t: other, js: () => {} } }).exports.f);
    assert.eq(t.get(1)(), 43);
}
