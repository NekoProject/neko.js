// A value that running WebAssembly code has on its stack stays the same until the code returns,
// also if a table or a Global that has the value as well is collected in the meantime (NJS-549).

import assert from 'neko:assert';

const { Global, Instance, Table } = WebAssembly;

// Only WebAssembly code can put the same reference in two places: each time that JS stores a
// value, it gets a new one.
// (module (import "env" "t" (table $t 1 externref))
//         (import "env" "g" (global $g (mut externref)))
//         (import "env" "otherTable" (table $otherTable 1 externref))
//         (import "env" "otherGlobal" (global $otherGlobal (mut externref)))
//         (func (export "copyTable")
//             (table.copy $otherTable $t (i32.const 0) (i32.const 0) (i32.const 1)))
//         (func (export "copyGlobal") (global.set $otherGlobal (global.get $g))))
const copier = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 58, 4, 3, 101, 110, 118, 1, 116, 1, 111, 0, 1, 3, 101, 110, 118, 1, 103, 3, 111, 1, 3, 101, 110,
    118, 10, 111, 116, 104, 101, 114, 84, 97, 98, 108, 101, 1, 111, 0, 1, 3, 101, 110, 118, 11, 111,
    116, 104, 101, 114, 71, 108, 111, 98, 97, 108, 3, 111, 1,
    3, 3, 2, 0, 0,
    7, 26, 2, 9, 99, 111, 112, 121, 84, 97, 98, 108, 101, 0, 0, 10, 99, 111, 112, 121, 71, 108, 111, 98,
    97, 108, 0, 1,
    10, 21, 2, 12, 0, 65, 0, 65, 0, 65, 1, 252, 14, 1, 0, 11, 6, 0, 35, 0, 36, 1, 11,
]));
// (module (import "env" "js" (func $js))
//         (import "env" "t" (table $t 1 externref))
//         (import "env" "g" (global $g (mut externref)))
//         (func (export "takeTable") (result externref)
//             (table.get $t (i32.const 0))
//             (table.set $t (i32.const 0) (ref.null extern))
//             (call $js))
//         (func (export "takeGlobal") (result externref)
//             (global.get $g)
//             (global.set $g (ref.null extern))
//             (call $js))
//         (func (export "pass") (param externref)
//             (table.set $t (i32.const 0) (local.get 0))
//             (table.set $t (i32.const 0) (ref.null extern))
//             (global.set $g (local.get 0))
//             (global.set $g (ref.null extern))))
const holder = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 12, 3, 96, 0, 0, 96, 0, 1, 111, 96, 1, 111, 0,
    2, 29, 3, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 1, 116, 1, 111, 0, 1, 3, 101, 110,
    118, 1, 103, 3, 111, 1,
    3, 4, 3, 1, 1, 2,
    7, 33, 3, 9, 116, 97, 107, 101, 84, 97, 98, 108, 101, 0, 1, 10, 116, 97, 107, 101, 71, 108, 111, 98,
    97, 108, 0, 2, 4, 112, 97, 115, 115, 0, 3,
    10, 50, 3, 14, 0, 65, 0, 37, 0, 65, 0, 208, 111, 38, 0, 16, 0, 11, 10, 0, 35, 0, 208, 111, 36, 0,
    16, 0, 11, 22, 0, 65, 0, 32, 0, 38, 0, 65, 0, 208, 111, 38, 0, 32, 0, 36, 0, 208, 111, 36, 0, 11,
]));
const newTable = () => new Table({ element: 'externref', initial: 1 }, null);
const newGlobal = () => new Global({ value: 'externref', mutable: true }, null);

// Gets the references of values that were freed too early.
const others = new Table({ element: 'externref', initial: 0 });

function addOthers() {
    for (let i = 0; i < 20; i++) {
        others.grow(1, { other: others.length });
    }
}

function run(name, js) {
    const t = newTable();
    const g = newGlobal();
    const env = { otherTable: newTable(), otherGlobal: newGlobal() };
    const value = { name };
    const ref = new WeakRef(value);

    if (name === 'takeTable') {
        t.set(0, value);
    } else {
        g.value = value;
    }
    // Nothing keeps this instance after that, which has imported the other table and Global.
    (() => {
        const { copyTable, copyGlobal } = new Instance(copier, { env: { t, g, ...env } }).exports;

        copyTable();
        copyGlobal();
    })();

    const { exports } = new Instance(holder, { env: { t, g, js: () => js(env, exports) } });

    assert.is(exports[name](), value, name);

    return ref;
}

const refs = [];

for (const name of [ 'takeTable', 'takeGlobal' ]) {
    // Both have the value, and the running code keeps neither of them.
    refs.push(run(name, env => {
        env.otherTable = env.otherGlobal = undefined;
        neko.engine.gc.run();
        addOthers();
    }));

    // The argument of a call that returns before the one which has the value on its stack.
    for (let i = 0; i < 5; i++) {
        refs.push(run(name, (env, { pass }) => {
            const value = { passed: i };

            refs.push(new WeakRef(value));
            pass(value);
            addOthers();
            pass(null);
            addOthers();
        }));
    }
}

for (let i = 0; i < 3; i++) {
    // A WeakRef keeps its target until the current job ends.
    await new Promise(resolve => setTimeout(resolve));
    neko.engine.gc.run();
}

for (let i = 0; i < others.length; i++) {
    assert.eq(others.get(i).other, i, 'every other value has a reference of its own');
}

assert.eq(refs.filter(ref => ref.deref() !== undefined).length, 0, 'the values are gone after the calls');
