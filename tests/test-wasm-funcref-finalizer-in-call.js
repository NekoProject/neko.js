// Tables, Globals and instances that have functions of each other can be collected while
// WebAssembly code waits for JS. Nothing may use them any more when the call returns (NJS-485).

import assert from 'neko:assert';

const { Global, Instance, Table } = WebAssembly;

// (module (import "env" "js" (func $js))
//         (func (export "run") (call $js)))
const runner = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 2, 1, 0,
    7, 7, 1, 3, 114, 117, 110, 0, 1,
    10, 6, 1, 4, 0, 16, 0, 11,
]));
// Puts its function into the table and the global that it imports.
// (module (import "env" "js" (func))
//         (import "env" "t" (table $t 2 funcref))
//         (import "env" "g" (global $g (mut funcref)))
//         (func $f (result i32) (i32.const 5))
//         (func $init (global.set $g (ref.func $f)))
//         (start $init)
//         (elem (table $t) (i32.const 0) func $f $f))
const owner = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 0, 1, 127,
    2, 29, 3, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 1, 116, 1, 112, 0, 2, 3, 101, 110,
    118, 1, 103, 3, 112, 1,
    3, 3, 2, 1, 0,
    8, 1, 2,
    9, 10, 1, 2, 0, 65, 0, 11, 0, 2, 1, 1,
    10, 13, 2, 4, 0, 65, 5, 11, 6, 0, 210, 1, 36, 0, 11,
]));
// (module (import "env" "js" (func))
//         (func (export "f") (result i32) (i32.const 3)))
const late = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 0, 1, 127,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 2, 1, 1,
    7, 5, 1, 1, 102, 0, 1,
    10, 6, 1, 4, 0, 65, 3, 11,
]));
// Takes the place of what was freed.
// (module (table $t (export "t") 2 funcref)
//         (func $f (export "f") (result i32) (i32.const 9))
//         (elem (table $t) (i32.const 0) func $f $f))
const fresh = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 2, 1, 0,
    4, 4, 1, 112, 0, 2,
    7, 9, 2, 1, 116, 1, 0, 1, 102, 0, 0,
    9, 10, 1, 2, 0, 65, 0, 11, 0, 2, 0, 0,
    10, 6, 1, 4, 0, 65, 9, 11,
]));
function makeCycle() {
    const js = () => {};
    const t = new Table({ element: 'anyfunc', initial: 2 });
    const g = new Global({ value: 'funcref', mutable: true }, null);

    new Instance(owner, { env: { js, t, g } });
    // Only the first instance has the table. The garbage collector frees that one first, and
    // with it the table, which then gives up a function of an instance that is still there.
    t.set(1, new Instance(late, { env: { js } }).exports.f);

    return new WeakRef(js);
}

const refs = [];
const created = [];
const { run } = new Instance(runner, {
    env: {
        js() {
            neko.engine.gc.run();
            for (let i = 0; i < 40; i++) {
                created.push(new Instance(fresh).exports);
            }
        },
    },
}).exports;

for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 20; j++) {
        refs.push(makeCycle());
    }
    // A WeakRef keeps its target until the current job ends.
    await new Promise(resolve => setTimeout(resolve));
    run();
    assert.eq(refs.filter(ref => ref.deref() !== undefined).length, 0, 'the garbage is gone within the call');
    await new Promise(resolve => setTimeout(resolve));
    neko.engine.gc.run();
}

for (const { f, t } of created) {
    assert.eq(f(), 9);
    assert.eq(t.get(1)(), 9);
}
