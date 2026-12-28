// A Table that JS creates has its own elements, also while no module uses it (NJS-89).

import assert from 'neko:assert';

{
    const t = new WebAssembly.Table({ element: 'externref', initial: 1, maximum: 2 }, 'a');

    assert.eq(t.length, 1, 'the length is initial');
    assert.eq(t.get(0), 'a', 'the elements have the initial value');
    t.set(0, 'b');
    assert.eq(t.get(0), 'b', 'set() replaces an element');
    assert.eq(t.grow(1, 'c'), 1, 'grow() returns the old length');
    assert.eq(t.length, 2);
    assert.eq(t.get(0), 'b', 'grow() keeps the elements');
    assert.eq(t.get(1), 'c', 'the new elements have the value that grow() got');
}

{
    const t = new WebAssembly.Table({ element: 'externref', initial: 2 });
    const o = {};

    assert.is(t.get(0), undefined, 'without an initial value, an externref is undefined');
    t.set(0, null);
    assert.is(t.get(0), null, 'null stays null');
    t.set(0, o);
    assert.is(t.get(0), o, 'an object keeps its identity');
    t.set(0);
    assert.is(t.get(0), undefined, 'set() without a value stores undefined');
    t.grow(1);
    assert.is(t.get(2), undefined, 'and so does grow()');
    t.grow(1, null);
    assert.is(t.get(3), null);
}

// (module (func (export "one") (result i32) (i32.const 1))
//         (func (export "two") (result i32) (i32.const 2)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 3, 2, 0, 0,
    7, 13, 2, 3, 111, 110, 101, 0, 0, 3, 116, 119, 111, 0, 1,
    10, 11, 2, 4, 0, 65, 1, 11, 4, 0, 65, 2, 11,
]));

{
    const { one, two } = new WebAssembly.Instance(module).exports;
    const t = new WebAssembly.Table({ element: 'anyfunc', initial: 2 });

    assert.is(t.get(0), null, 'without an initial value, a funcref is null');
    t.set(1, one);
    assert.is(t.get(1), one, 'a function keeps its identity');
    assert.eq(t.get(1)(), 1, 'and can be called');
    t.set(1);
    assert.is(t.get(1), null, 'set() without a value stores null');
    assert.eq(t.grow(1), 2);
    assert.is(t.get(2), null, 'and so does grow()');
    t.grow(2, two);
    assert.is(t.get(3), two);
    assert.is(t.get(4), two);
    assert.eq(t.length, 5);
    assert.is(new WebAssembly.Table({ element: 'anyfunc', initial: 3 }, one).get(2), one, 'an initial function');
    assert.is(new WebAssembly.Table({ element: 'anyfunc', initial: 1 }, null).get(0), null);
    assert.is(new WebAssembly.Table({ element: 'anyfunc', initial: 1 }, undefined).get(0), null);
}
