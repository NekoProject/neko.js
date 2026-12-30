// If JS fails to create an instance while WebAssembly code waits for it, what is left of the
// instance stays until the outermost call returns. A table that grows in the meantime must not
// stumble over it (NJS-485).

import assert from 'neko:assert';

const { Instance, RuntimeError, Table } = WebAssembly;

// The second segment replaces the function of the first one, and the last one doesn't fit into a
// table of two elements. A WeakRef to the function that the instance imports tells whether it's
// gone.
// (module (import "env" "js" (func))
//         (import "env" "t" (table $t 1 funcref))
//         (func $f (result i32) (i32.const 6))
//         (func $g (result i32) (i32.const 7))
//         (elem (table $t) (i32.const 0) func $f)
//         (elem (table $t) (i32.const 0) func $g)
//         (elem (table $t) (i32.const 2) func $f))
const failing = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 0, 1, 127,
    2, 20, 2, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 3, 2, 1, 1,
    9, 25, 3, 2, 0, 65, 0, 11, 0, 1, 1, 2, 0, 65, 0, 11, 0, 1, 2, 2, 0, 65, 2, 11, 0, 1, 1,
    10, 11, 2, 4, 0, 65, 6, 11, 4, 0, 65, 7, 11,
]));
// (module (type $number (func (result i32)))
//         (import "env" "js" (func $js))
//         (import "env" "t" (table $t 2 funcref))
//         (func $f (export "f") (result i32) (i32.const 5))
//         (func (export "run") (call $js))
//         (func (export "call") (param i32) (result i32)
//             (call_indirect $t (type $number) (local.get 0)))
//         (func (export "grow") (param i32) (result i32)
//             (table.grow $t (ref.func $f) (local.get 0))))
const user = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 13, 3, 96, 0, 1, 127, 96, 0, 0, 96, 1, 127, 1, 127,
    2, 20, 2, 3, 101, 110, 118, 2, 106, 115, 0, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 2,
    3, 5, 4, 0, 1, 2, 2,
    7, 25, 4, 1, 102, 0, 1, 3, 114, 117, 110, 0, 2, 4, 99, 97, 108, 108, 0, 3, 4, 103, 114, 111, 119, 0,
    4,
    10, 29, 4, 4, 0, 65, 5, 11, 4, 0, 16, 0, 11, 7, 0, 32, 0, 17, 0, 0, 11, 9, 0, 210, 1, 32, 0, 252,
    15, 0, 11,
]));
const refs = [];

function fail(t) {
    const js = () => {};

    refs.push(new WeakRef(js));
    assert.throws(() => new Instance(failing, { env: { js, t } }), RuntimeError);
}

// Far more than there is room for, so the elements move.
const DELTA = 1000;
const ways = {
    'Table.grow()': (t, { f }) => t.grow(DELTA, f),
    'table.grow': (t, { grow }) => grow(DELTA),
};

for (const [ name, grow ] of Object.entries(ways)) {
    for (const isSame of [ true, false ]) {
        const newTable = () => new Table({ element: 'anyfunc', initial: 2 }, null);
        const t = newTable();
        const failingTable = isSame ? t : newTable();
        const { exports } = new Instance(user, {
            env: {
                t,
                js() {
                    fail(failingTable);
                    assert.is(failingTable.get(0), null, name);
                    assert.eq(grow(t, exports), 2, name);
                    assert.eq(exports.call(1), 5, `${name}: a function from before`);
                    assert.eq(exports.call(DELTA + 1), 5, `${name}: a new one`);
                },
            },
        });

        t.set(1, exports.f);
        exports.run();
        assert.eq(t.length, DELTA + 2, name);
        assert.eq(t.get(1)(), 5, name);
        assert.eq(t.get(DELTA + 1)(), 5, name);
    }
}

for (let i = 0; i < 3; i++) {
    // A WeakRef keeps its target until the current job ends.
    await new Promise(resolve => setTimeout(resolve));
    neko.engine.gc.run();
}

assert.eq(refs.filter(ref => ref.deref() !== undefined).length, 0, 'the failed instances are gone after the calls');
