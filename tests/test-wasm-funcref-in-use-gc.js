// A function that running WebAssembly code has on its stack stays valid until the code returns,
// also if the table or the global that it comes from has another one by then, and the garbage
// collector runs in the meantime. After that, its instance can be collected (NJS-485).

import assert from 'neko:assert';

const { Global, Instance, Table } = WebAssembly;

// The memory shows whether the instance is still there. A WeakRef to the function that it
// imports tells whether it's gone.
// (module (import "env" "js" (func))
//         (memory 1)
//         (data (i32.const 0) "\4b")
//         (func $f (export "f") (result i32) (i32.add (i32.const 2) (i32.load8_u (i32.const 0))))
//         (func (export "giveF") (result funcref) (ref.func $f)))
const maker = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 12, 3, 96, 0, 0, 96, 0, 1, 127, 96, 0, 1, 112,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 3, 2, 1, 2,
    5, 3, 1, 0, 1,
    7, 13, 2, 1, 102, 0, 1, 5, 103, 105, 118, 101, 70, 0, 2,
    10, 17, 2, 10, 0, 65, 2, 65, 0, 45, 0, 0, 106, 11, 4, 0, 210, 1, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 75,
]));
// read...() get a function from the table, the global or a call, and return it after they have
// called $js. take...() also clear the table and the global before that.
// (module (type $give (func (result funcref)))
//         (import "env" "js" (func $js))
//         (import "env" "t" (table $t 1 funcref))
//         (import "env" "g" (global $g (mut funcref)))
//         (func (export "readTable") (result funcref)
//             (table.get $t (i32.const 0))
//             (call $js))
//         (func (export "readGlobal") (result funcref)
//             (global.get $g)
//             (call $js))
//         (func (export "readResult") (result funcref)
//             (call_indirect $t (type $give) (i32.const 0))
//             (call $js))
//         (func $clear (export "clear")
//             (table.set $t (i32.const 0) (ref.null func))
//             (global.set $g (ref.null func)))
//         (func (export "takeTable") (result funcref)
//             (table.get $t (i32.const 0))
//             (call $clear)
//             (call $js))
//         (func (export "takeGlobal") (result funcref)
//             (global.get $g)
//             (call $clear)
//             (call $js))
//         (func (export "takeResult") (result funcref)
//             (call_indirect $t (type $give) (i32.const 0))
//             (call $clear)
//             (call $js))
//         (func (export "pass") (param funcref)))
const holder = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 12, 3, 96, 0, 1, 112, 96, 0, 0, 96, 1, 112, 0,
    2, 29, 3, 3, 101, 110, 118, 2, 106, 115, 0, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1, 3, 101, 110,
    118, 1, 103, 3, 112, 1,
    3, 9, 8, 0, 0, 0, 1, 0, 0, 0, 2,
    7, 92, 8, 9, 114, 101, 97, 100, 84, 97, 98, 108, 101, 0, 1, 10, 114, 101, 97, 100, 71, 108, 111, 98,
    97, 108, 0, 2, 10, 114, 101, 97, 100, 82, 101, 115, 117, 108, 116, 0, 3, 5, 99, 108, 101, 97, 114,
    0, 4, 9, 116, 97, 107, 101, 84, 97, 98, 108, 101, 0, 5, 10, 116, 97, 107, 101, 71, 108, 111, 98, 97,
    108, 0, 6, 10, 116, 97, 107, 101, 82, 101, 115, 117, 108, 116, 0, 7, 4, 112, 97, 115, 115, 0, 8,
    10, 75, 8, 8, 0, 65, 0, 37, 0, 16, 0, 11, 6, 0, 35, 0, 16, 0, 11, 9, 0, 65, 0, 17, 0, 0, 16, 0, 11,
    12, 0, 65, 0, 208, 112, 38, 0, 208, 112, 36, 0, 11, 10, 0, 65, 0, 37, 0, 16, 4, 16, 0, 11, 8, 0, 35,
    0, 16, 4, 16, 0, 11, 11, 0, 65, 0, 17, 0, 0, 16, 4, 16, 0, 11, 2, 0, 11,
]));
// Its functions get the references of those that are gone, and must not be mistaken for them.
// (module (memory 1)
//         (func (result i32) (i32.const 0))
//         (func (result i32) (i32.const 0))
//         (func (result i32) (i32.const 0)))
const junk = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 4, 3, 0, 0, 0,
    5, 3, 1, 0, 1,
    10, 16, 3, 4, 0, 65, 0, 11, 4, 0, 65, 0, 11, 4, 0, 65, 0, 11,
]));
const newTable = f => new Table({ element: 'anyfunc', initial: 1 }, f ?? null);
const newGlobal = f => new Global({ value: 'funcref', mutable: true }, f ?? null);

function collect() {
    for (let i = 0; i < 3; i++) {
        neko.engine.gc.run();
    }

    // Takes the place of what was freed too early.
    for (let i = 0; i < 100; i++) {
        new Instance(junk);
    }
}

// Calls this function of the holder with a function of a new instance in the table, in the Global
// and in two more places that the holder doesn't know. While it runs, `js` gets all of them.
function run(name, js) {
    const imported = () => {};
    const t = newTable();
    const g = newGlobal();
    const env = { t, g };
    const { exports } = new Instance(holder, { env: { t, g, js: () => js(env) } });

    env.exports = exports;
    // Nothing else has the instance of the function after that.
    (() => {
        const { f, giveF } = new Instance(maker, { env: { js: imported } }).exports;

        t.set(0, name.endsWith('Result') ? giveF : f);
        g.value = f;
        env.other = newTable(f);
        env.otherGlobal = newGlobal(f);
    })();

    const f = exports[name]();

    assert.eq(f(), 77, name);

    return new WeakRef(imported);
}

const refs = [];

for (const from of [ 'Table', 'Global', 'Result' ]) {
    refs.push(run(`take${from}`, env => {
        env.other.set(0, null);
        env.otherGlobal.value = null;
        collect();
    }));

    // Running code doesn't keep these, so it doesn't help that they have the function as well.
    refs.push(run(`take${from}`, env => {
        env.other = env.otherGlobal = undefined;
        collect();
    }));

    refs.push(run(`read${from}`, env => {
        env.t.set(0, null);
        env.g.value = null;
        env.other = env.otherGlobal = undefined;
        collect();
    }));

    // The calls below return before the one that has the function on its stack.
    refs.push(run(`read${from}`, env => {
        env.other = env.otherGlobal = undefined;
        env.exports.clear();
        collect();
    }));

    refs.push(run(`read${from}`, env => {
        env.exports.pass(env.other.get(0));
        env.other = env.otherGlobal = undefined;
        env.exports.clear();
        env.exports.pass(null);
        collect();
    }));

    refs.push(run(`take${from}`, env => {
        env.exports.pass(env.other.get(0));
        env.other = env.otherGlobal = undefined;
        collect();
    }));
}

for (let i = 0; i < 3; i++) {
    // A WeakRef keeps its target until the current job ends.
    await new Promise(resolve => setTimeout(resolve));
    neko.engine.gc.run();
}

assert.eq(refs.filter(ref => ref.deref() !== undefined).length, 0, 'the instances are gone after the calls');
