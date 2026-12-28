// An instance keeps the storage of the Globals that it imports alive, whoever
// owns it, and a cycle of instances that import from each other is collected.

import assert from 'neko:assert';

// (module (import "env" "f" (func))
//         (global $g (export "g") (mut i32) (i32.const 1))
//         (func (export "get") (result i32) global.get $g)
//         (func (export "set") (param i32) local.get 0 global.set $g))
const definer = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 12, 3, 96, 0, 1, 127, 96, 1, 127, 0, 96, 0, 0,
    2, 9, 1, 3, 101, 110, 118, 1, 102, 0, 2,
    3, 3, 2, 0, 1,
    6, 6, 1, 127, 1, 65, 1, 11,
    7, 17, 3, 3, 103, 101, 116, 0, 1, 3, 115, 101, 116, 0, 2, 1, 103, 3, 0,
    10, 13, 2, 4, 0, 35, 0, 11, 6, 0, 32, 0, 36, 0, 11,
]);

// (module (import "env" "g" (global $g (mut i32)))
//         (export "g" (global $g))
//         (func (export "get") (result i32) global.get $g)
//         (func (export "set") (param i32) local.get 0 global.set $g))
const importer = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 1, 127, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 127, 1,
    3, 3, 2, 0, 1,
    7, 17, 3, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1, 1, 103, 3, 0,
    10, 13, 2, 4, 0, 35, 0, 11, 6, 0, 32, 0, 36, 0, 11,
]);

const link = (bytes, env) => new WebAssembly.Instance(new WebAssembly.Module(bytes), { env }).exports;

function collect() {
    neko.engine.gc.run();
    neko.engine.gc.run();

    // Allocations of about the same sizes, so that freed memory is used again.
    const junk = [];

    for (let i = 0; i < 200; i++) {
        junk.push(new Uint8Array(16 + 8 * (i % 100)).fill(0xaa));
    }
}

// Each function drops everything but what it returns.
function dropExporter(watch) {
    const a = link(definer, { f() {} });
    const { get, set } = link(importer, { g: a.g });

    watch.push(new WeakRef(a));

    return { get, set };
}

function dropGlobal(watch) {
    const g = new WebAssembly.Global({ value: 'i32', mutable: true }, 1);
    const { get } = link(importer, { g });
    const { set } = link(importer, { g });

    watch.push(new WeakRef(g));

    return { get, set };
}

for (const drop of [ dropExporter, dropGlobal ]) {
    const watch = [];
    const { get, set } = drop(watch);

    collect();
    // A WeakRef keeps its target until the current job ends.
    await new Promise(resolve => setTimeout(resolve));
    collect();

    assert.eq(watch[0].deref(), undefined, `${drop.name}: collected`);
    assert.eq(get(), 1, `${drop.name}: the value is still there`);
    set(77);
    assert.eq(get(), 77, `${drop.name}: and can be written`);
}

// The second instance keeps the first one alive through the Global, and the first
// one keeps the second one alive through the function that it imports.
function dropCycle() {
    let b;
    const a = link(definer, { f: () => b });

    b = link(importer, { g: a.g });
    b.set(5);
    assert.eq(a.get(), 5);

    return [ new WeakRef(a), new WeakRef(b) ];
}

const cycle = dropCycle();

collect();
await new Promise(resolve => setTimeout(resolve));
collect();
assert.ok(cycle.every(ref => ref.deref() === undefined), 'the cycle is collected');
