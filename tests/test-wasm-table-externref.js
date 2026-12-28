// The values of an externref table are the same for JS and for all instances that use it, and
// undefined isn't null there (NJS-89).

import assert from 'neko:assert';

// (module (import "env" "t" (table $t 1 externref))
//         (table $own (export "own") 2 externref)
//         (func (export "get") (param i32) (result externref) (table.get $t (local.get 0)))
//         (func (export "set") (param i32 externref) (table.set $t (local.get 0) (local.get 1)))
//         (func (export "grow") (param externref i32) (result i32)
//             (table.grow $t (local.get 0) (local.get 1)))
//         (func (export "fill") (param i32 externref i32)
//             (table.fill $t (local.get 0) (local.get 1) (local.get 2)))
//         (func (export "copyOut") (param i32 i32 i32)
//             (table.copy $own $t (local.get 0) (local.get 1) (local.get 2)))
//         (func (export "isNull") (param i32) (result i32)
//             (ref.is_null (table.get $t (local.get 0)))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 34, 6, 96, 1, 127, 1, 111, 96, 2, 127, 111, 0, 96, 2, 111, 127, 1, 127, 96, 3, 127, 111, 127, 0,
    96, 3, 127, 127, 127, 0, 96, 1, 127, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 111, 0, 1,
    3, 7, 6, 0, 1, 2, 3, 4, 5,
    4, 4, 1, 111, 0, 2,
    7, 52, 7, 3, 111, 119, 110, 1, 1, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1, 4, 103, 114, 111,
    119, 0, 2, 4, 102, 105, 108, 108, 0, 3, 7, 99, 111, 112, 121, 79, 117, 116, 0, 4, 6, 105, 115, 78,
    117, 108, 108, 0, 5,
    10, 60, 6, 6, 0, 32, 0, 37, 0, 11, 8, 0, 32, 0, 32, 1, 38, 0, 11, 9, 0, 32, 0, 32, 1, 252, 15, 0,
    11, 11, 0, 32, 0, 32, 1, 32, 2, 252, 17, 0, 11, 12, 0, 32, 0, 32, 1, 32, 2, 252, 14, 1, 0, 11, 7, 0,
    32, 0, 37, 0, 209, 11,
]));

const newInstance = t => new WebAssembly.Instance(module, { env: { t } }).exports;

{
    const values = [ {}, undefined, null, 'text', 0, -0, NaN, 1n, Symbol('s'), () => {}, [], true ];
    const t = new WebAssembly.Table({ element: 'externref', initial: values.length });

    values.forEach((value, i) => t.set(i, value));

    const a = newInstance(t);
    const b = newInstance(t);

    values.forEach((value, i) => {
        assert.is(t.get(i), value, 'JS reads what it wrote before the import');
        assert.is(a.get(i), value, 'an instance reads it');
        assert.is(b.get(i), value, 'and so does another one');
        assert.eq(a.isNull(i), value === null ? 1 : 0, 'only null is a null reference');
    });

    const o = { name: 'a' };

    a.set(0, o);
    assert.is(t.get(0), o, 'JS reads what an instance wrote');
    assert.is(b.get(0), o, 'and so does another instance');
    t.set(1, 'js');
    assert.eq([ a.get(1), b.get(1) ], [ 'js', 'js' ], 'both read what JS writes');
    t.set(1, undefined);
    assert.is(t.get(1), undefined);
    assert.is(a.get(1), undefined);
    t.set(1, null);
    assert.is(t.get(1), null);

    assert.eq(b.grow('b', 100), values.length);
    assert.eq([ t.length, t.get(111), a.get(111) ], [ 112, 'b', 'b' ], 'an instance grows the table');
    assert.eq(t.grow(200, o), 112);
    assert.is(b.get(311), o, 'JS grows it');
    a.fill(2, 'x', 2);
    assert.eq([ t.get(2), b.get(3), t.get(4) ], [ 'x', 'x', 0 ]);

    b.copyOut(0, 0, 2);
    assert.is(b.own.get(0), o, 'a value of another instance in an own table');
    assert.is(b.own.get(1), null);
    assert.is(a.own.get(0), null, 'the elements of a table that a module defines are null at first');
    b.own.set(1, undefined);
    assert.is(b.own.get(1), undefined);
}

// A value stays when the instance that wrote it is gone.
{
    const t = new WebAssembly.Table({ element: 'externref', initial: 2 }, { by: 'JS' });

    (() => newInstance(t).set(0, { by: 'an instance' }))();
    neko.engine.gc.run();
    await new Promise(resolve => setTimeout(resolve, 0));
    neko.engine.gc.run();

    const { get } = newInstance(t);

    assert.eq([ t.get(0), t.get(1) ], [ { by: 'an instance' }, { by: 'JS' } ]);
    assert.is(get(0), t.get(0));
}
