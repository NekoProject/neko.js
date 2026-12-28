// Instances of one Module share a mutable Global if they are given the same one,
// and don't affect each other if they are not.

import assert from 'neko:assert';

// (module (import "env" "g" (global $g (mut i32)))
//         (func (export "get") (result i32) global.get $g)
//         (func (export "set") (param i32) local.get 0 global.set $g))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 1, 127, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 127, 1,
    3, 3, 2, 0, 1,
    7, 13, 2, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1,
    10, 13, 2, 4, 0, 35, 0, 11, 6, 0, 32, 0, 36, 0, 11,
]));
const link = g => new WebAssembly.Instance(module, { env: { g } }).exports;
const newGlobal = value => new WebAssembly.Global({ value: 'i32', mutable: true }, value);

{
    const g = newGlobal(1);
    const a = link(g);
    const b = link(g);

    a.set(5);
    assert.eq(b.get(), 5, 'the second instance sees a write of the first');
    b.set(6);
    assert.eq(a.get(), 6, 'the first instance sees a write of the second');
    g.value = 7;
    assert.eq(a.get(), 7, 'the first instance sees a write of JS');
    assert.eq(b.get(), 7, 'the second instance sees a write of JS');

    // One that is linked later starts with the current value.
    assert.eq(link(g).get(), 7, 'a later instance starts with the current value');
}

{
    const g = newGlobal(1);
    const h = newGlobal(2);
    const a = link(g);
    const b = link(h);

    a.set(5);
    assert.eq(b.get(), 2, 'the instance with the other Global keeps its value');
    h.value = 6;
    assert.eq(a.get(), 5, 'and so does the first');
    assert.eq(g.value, 5, 'the first Global has the value of the first instance');
    assert.eq(b.get(), 6, 'the second instance has the value of the second Global');
}
