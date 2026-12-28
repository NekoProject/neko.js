// A start function uses the Global that is imported, so JS sees what it writes
// while it runs, and afterwards even if it fails.

import assert from 'neko:assert';

// (module (import "env" "f" (func $f))
//         (import "env" "g" (global $g (mut i32)))
//         (func $start
//             (global.set $g (i32.add (global.get $g) (i32.const 5)))
//             (call $f)
//             (global.set $g (i32.add (global.get $g) (i32.const 1))))
//         (start $start))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 18, 2, 3, 101, 110, 118, 1, 102, 0, 0, 3, 101, 110, 118, 1, 103, 3, 127, 1,
    3, 2, 1, 0,
    8, 1, 1,
    10, 20, 1, 18, 0, 35, 0, 65, 5, 106, 36, 0, 16, 0, 35, 0, 65, 1, 106, 36, 0, 11,
]));
const newGlobal = value => new WebAssembly.Global({ value: 'i32', mutable: true }, value);

{
    const g = newGlobal(1);

    new WebAssembly.Instance(module, { env: { g, f() {} } });
    assert.eq(g.value, 7, 'JS sees what the start function wrote');
}

{
    const g = newGlobal(1);
    let seen;

    new WebAssembly.Instance(module, { env: { g, f() {
        seen = g.value;
        g.value = 40;
    } } });
    assert.eq(seen, 6, 'JS sees the value while the start function runs');
    assert.eq(g.value, 41, 'the start function sees what JS wrote');
}

{
    const g = newGlobal(1);
    const error = new RangeError('from f');

    try {
        new WebAssembly.Instance(module, { env: { g, f() {
            throw error;
        } } });
        assert.fail('should have thrown');
    } catch (e) {
        assert.is(e, error, 'the error of the import is thrown');
    }

    assert.eq(g.value, 6, 'the value that was written before the error stays');
}

// (module (import "env" "g" (global $g (mut i32)))
//         (func $start (global.set $g (i32.const 6)) unreachable)
//         (start $start))
{
    const trap = new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        1, 4, 1, 96, 0, 0,
        2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 127, 1,
        3, 2, 1, 0,
        8, 1, 0,
        10, 9, 1, 7, 0, 65, 6, 36, 0, 0, 11,
    ]));
    const g = newGlobal(1);

    assert.throws(() => new WebAssembly.Instance(trap, { env: { g } }));
    assert.eq(g.value, 6, 'the value that was written before the trap stays');

    // The instance that failed is gone, and the Global still works.
    g.value = 10;
    new WebAssembly.Instance(module, { env: { g, f() {} } });
    assert.eq(g.value, 16, 'the Global can be imported again');
}

// The start function of one instance creates another instance of the same module.
{
    const outer = newGlobal(1);
    const inner = newGlobal(100);

    new WebAssembly.Instance(module, { env: { g: outer, f() {
        new WebAssembly.Instance(module, { env: { g: inner, f() {} } });
    } } });
    assert.eq(outer.value, 7, 'the outer instance keeps its own Global');
    assert.eq(inner.value, 106, 'the inner instance has the other one');
}
