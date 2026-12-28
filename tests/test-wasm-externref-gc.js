// A JS value that WASM code got stays alive exactly as long as a global, a table or running code
// has it, and not as long as the instance (NJS-197).

import assert from 'neko:assert';

const { Global, Instance, RuntimeError, Table } = WebAssembly;

// (module (import "env" "js" (func $js))
//         (import "env" "t" (table $t 2 externref))
//         (table $own (export "own") 4 externref)
//         (global $g (export "g") (mut externref) (ref.null extern))
//         (func (export "pass") (param externref) (result externref) (local.get 0))
//         (func (export "two") (param externref i32))
//         (func (export "trap") (param externref) (unreachable))
//         (func (export "nest") (call $js))
//         (func (export "setGlobal") (param externref) (global.set $g (local.get 0)))
//         (func (export "set") (param i32 externref) (table.set $t (local.get 0) (local.get 1)))
//         (func (export "fill") (param i32 externref i32)
//             (table.fill $t (local.get 0) (local.get 1) (local.get 2)))
//         (func (export "grow") (param externref i32) (result i32)
//             (table.grow $t (local.get 0) (local.get 1)))
//         (func (export "copy") (param i32 i32 i32)
//             (table.copy $t $own (local.get 0) (local.get 1) (local.get 2)))
//         (func (export "init") (param i32 i32 i32)
//             (table.init $t $nulls (local.get 0) (local.get 1) (local.get 2)))
//         (func (export "swapGlobal") (param externref) (result externref)
//             (global.get $g) (global.set $g (local.get 0)) (call $js))
//         (func (export "swapElement") (param externref) (result externref)
//             (table.get $t (i32.const 0)) (table.set $t (i32.const 0) (local.get 0)) (call $js))
//         (func (export "fillOver") (result externref)
//             (table.get $t (i32.const 0))
//             (table.fill $t (i32.const 0) (ref.null extern) (i32.const 1)) (call $js))
//         (func (export "copyOver") (result externref)
//             (table.get $t (i32.const 0))
//             (table.copy $t $own (i32.const 0) (i32.const 3) (i32.const 1)) (call $js))
//         (func (export "initOver") (result externref)
//             (table.get $t (i32.const 0))
//             (table.init $t $nulls (i32.const 0) (i32.const 0) (i32.const 1)) (call $js))
//         (elem $nulls externref (ref.null extern) (ref.null extern)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 45, 9, 96, 0, 0, 96, 1, 111, 1, 111, 96, 2, 111, 127, 0, 96, 1, 111, 0, 96, 2, 127, 111, 0, 96,
    3, 127, 111, 127, 0, 96, 2, 111, 127, 1, 127, 96, 3, 127, 127, 127, 0, 96, 0, 1, 111,
    2, 20, 2, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 1, 116, 1, 111, 0, 2,
    3, 16, 15, 1, 2, 3, 0, 3, 4, 5, 6, 7, 7, 1, 1, 8, 8, 8,
    4, 4, 1, 111, 0, 4,
    6, 6, 1, 111, 1, 208, 111, 11,
    7, 144, 1, 17, 3, 111, 119, 110, 1, 1, 1, 103, 3, 0, 4, 112, 97, 115, 115, 0, 1, 3, 116, 119, 111,
    0, 2, 4, 116, 114, 97, 112, 0, 3, 4, 110, 101, 115, 116, 0, 4, 9, 115, 101, 116, 71, 108, 111, 98,
    97, 108, 0, 5, 3, 115, 101, 116, 0, 6, 4, 102, 105, 108, 108, 0, 7, 4, 103, 114, 111, 119, 0, 8, 4,
    99, 111, 112, 121, 0, 9, 4, 105, 110, 105, 116, 0, 10, 10, 115, 119, 97, 112, 71, 108, 111, 98, 97,
    108, 0, 11, 11, 115, 119, 97, 112, 69, 108, 101, 109, 101, 110, 116, 0, 12, 8, 102, 105, 108, 108,
    79, 118, 101, 114, 0, 13, 8, 99, 111, 112, 121, 79, 118, 101, 114, 0, 14, 8, 105, 110, 105, 116, 79,
    118, 101, 114, 0, 15,
    9, 10, 1, 5, 111, 2, 208, 111, 11, 208, 111, 11,
    10, 164, 1, 15, 4, 0, 32, 0, 11, 2, 0, 11, 3, 0, 0, 11, 4, 0, 16, 0, 11, 6, 0, 32, 0, 36, 0, 11, 8,
    0, 32, 0, 32, 1, 38, 0, 11, 11, 0, 32, 0, 32, 1, 32, 2, 252, 17, 0, 11, 9, 0, 32, 0, 32, 1, 252, 15,
    0, 11, 12, 0, 32, 0, 32, 1, 32, 2, 252, 14, 0, 1, 11, 12, 0, 32, 0, 32, 1, 32, 2, 252, 12, 0, 0, 11,
    10, 0, 35, 0, 32, 0, 36, 0, 16, 0, 11, 14, 0, 65, 0, 37, 0, 65, 0, 32, 0, 38, 0, 16, 0, 11, 17, 0,
    65, 0, 37, 0, 65, 0, 208, 111, 65, 1, 252, 17, 0, 16, 0, 11, 18, 0, 65, 0, 37, 0, 65, 0, 65, 3, 65,
    1, 252, 14, 0, 1, 16, 0, 11, 18, 0, 65, 0, 37, 0, 65, 0, 65, 0, 65, 1, 252, 12, 0, 0, 16, 0, 11,
]));

// (module (import "env" "t" (table $t 2 externref))
//         (elem (table $t) (i32.const 0) externref (ref.null extern)))
const overwriter = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 111, 0, 2,
    9, 11, 1, 6, 0, 65, 0, 11, 111, 1, 208, 111, 11,
]));

// Without a function, nothing refers back to the instance, which is then freed at once.
// (module (global (export "g") (mut externref) (ref.null extern)))
const holder = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    6, 6, 1, 111, 1, 208, 111, 11,
    7, 5, 1, 1, 103, 3, 0,
]));

const newTable = (initial = 2) => new Table({ element: 'externref', initial }, null);
const make = (t = newTable(), js = () => {}) => new Instance(module, { env: { t, js } }).exports;

// A WeakRef keeps its target until the current job ends.
async function collect() {
    for (let i = 0; i < 2; i++) {
        await new Promise(resolve => setTimeout(resolve));
        neko.engine.gc.run();
    }
}

// Runs `use` with an object, and tells whether that is still alive when nothing in JS has it.
// `use` returns what has to stay alive meanwhile.
async function survives(use) {
    const { ref, keep } = (() => {
        const o = { marker: 1 };

        return { ref: new WeakRef(o), keep: use(o) };
    })();

    await collect();

    const alive = ref.deref() !== undefined;

    await collect();
    // Also makes sure that it isn't optimized away.
    assert.ok(keep, 'something is kept');

    return alive;
}

// Values that nothing refers to any more. The instance stays alive.

const e = make();

{
    const refs = [];
    const batch = () => {
        for (let i = 0; i < 128; i++) {
            const o = { i };

            refs.push(new WeakRef(o));
            assert.is(e.pass(o), o);
        }
    };

    batch();
    batch();
    await collect();
    assert.eq(refs.filter(ref => ref.deref()).length, 0, 'arguments whose call has returned');
}

const freed = {
    'an argument, when another one throws': (x, o) => {
        assert.throws(() => x.two(o, 1n), TypeError);
    },
    'an argument, when the function traps': (x, o) => {
        assert.throws(() => x.trap(o), RuntimeError);
    },
    'a global that WASM code sets again': (x, o) => {
        x.setGlobal(o);
        x.setGlobal('next');
    },
    'a global that JS sets again': (x, o) => {
        x.g.value = o;
        x.g.value = undefined;
    },
    'table.set': (x, o) => {
        x.set(0, o);
        x.set(0, null);
    },
    'table.fill': (x, o) => {
        x.fill(0, o, 2);
        x.fill(0, 'next', 2);
    },
    'table.copy': (x, o) => {
        x.set(1, o);
        x.copy(1, 0, 1);
    },
    'table.init': (x, o) => {
        x.fill(0, o, 2);
        x.init(0, 0, 2);
    },
    'Table.set': (x, o, t) => {
        t.set(0, o);
        t.set(0, 1);
    },
    'an element segment of another instance': (x, o, t) => {
        t.set(0, o);
        new Instance(overwriter, { env: { t } });
        assert.is(t.get(0), null);
    },
    'a value that was in several places': (x, o, t) => {
        x.fill(0, o, 2);
        x.own.set(1, o);
        x.g.value = o;
        x.copy(0, 0, 2);
        x.own.set(1);
        assert.is(x.pass(x.g.value), o);
        x.setGlobal(null);
        t.set(1, null);
    },
};

for (const name of Object.keys(freed)) {
    assert.notOk(await survives(o => {
        const t = newTable();
        const x = make(t);

        freed[name](x, o, t);

        return [ x, t ];
    }), `${name}: the old value is freed`);
}

// Values that a global or a table still has.

const kept = {
    'global.set': (x, o) => x.setGlobal(o),
    'Global.value': (x, o) => {
        x.g.value = o;
    },
    'table.set': (x, o) => x.set(1, o),
    'table.fill': (x, o) => x.fill(0, o, 2),
    'table.grow': (x, o) => x.grow(o, 1),
    'table.copy': (x, o) => {
        x.own.set(2, o);
        x.copy(0, 2, 1);
        x.own.set(2, null);
    },
    'Table.set': (x, o, t) => t.set(0, o),
    'Table.grow': (x, o, t) => t.grow(3, o),
};

for (const name of Object.keys(kept)) {
    assert.ok(await survives(o => {
        const t = newTable();
        const x = make(t);

        kept[name](x, o, t);

        return [ x, t ];
    }), `${name}: the value stays alive`);
}

// An instance and a table let go of their values when they are freed, and a table of externref
// doesn't keep the instances alive that use it.

assert.notOk(await survives(o => {
    const t = newTable();

    make(t).setGlobal(o);

    return t;
}), 'the global of an instance that is gone, whose table is not');

assert.ok(await survives(o => {
    const t = newTable();

    make(t).set(0, o);

    return t;
}), 'what an instance that is gone has put in a table');

assert.notOk(await survives(o => {
    const x = make(newTable());

    make(newTable()).own.set(0, o);

    return x;
}), 'the table of an instance that is gone');

// The same without the garbage collector.

assert.notOk(await survives(o => {
    new Instance(holder).exports.g.value = o;

    return true;
}), 'the global of an instance that was freed at once');

assert.notOk(await survives(o => {
    const t = newTable();

    new Instance(overwriter, { env: { t } });
    t.set(0, o);

    return true;
}), 'a table that was freed at once');

// Cycles through a global and a table.

assert.notOk(await survives(o => {
    const t = newTable();

    o.exports = make(t);
    o.exports.setGlobal(o);
    o.exports.set(0, o);
    o.exports.own.set(0, { t, o });

    return true;
}), 'a cycle');

// Running code can have the only reference to a value. The function that it calls uses new
// references, which must not take its place.

{
    const t = newTable();
    const x = make(t, () => {
        for (let i = 0; i < 20; i++) {
            x.own.set(i % 3, { i });
            x.pass({ i });
        }

        neko.engine.gc.run();
    });

    for (const name of [ 'swapGlobal', 'swapElement' ]) {
        x[name]({ name });
        assert.eq(x[name]('next'), { name }, name);
        assert.is(x[name](null), 'next', name);
    }

    for (const name of [ 'fillOver', 'copyOver', 'initOver' ]) {
        t.set(0, { name });
        assert.eq(x[name](), { name }, name);
        assert.is(t.get(0), null, name);
    }
}

// An instance and a table that are collected while other code runs.

{
    let o = { marker: 1 };
    const ref = new WeakRef(o);

    o.exports = make();
    o.exports.setGlobal(o);
    o.exports.own.set(0, o);
    await collect();

    const x = make(newTable(), () => {
        o = null;
        neko.engine.gc.run();

        for (let i = 0; i < 20; i++) {
            x.pass({ i });
        }

        assert.eq(ref.deref(), undefined, 'a cycle, while other code runs');
    });

    x.nest();
    assert.eq(x.pass(1), 1);
}

// The arguments of a nested call are freed when that returns, not with the outermost one.

{
    let o = { marker: 1 };
    const ref = new WeakRef(o);

    await collect();

    let alive;
    const x = make(newTable(), () => {
        x.pass(o);
        o = null;
        neko.engine.gc.run();
        alive = ref.deref() !== undefined;
    });

    x.nest();
    assert.eq(alive, false, 'an argument of a nested call');
}

// A Global that no instance uses keeps its value itself.
assert.is(new Global({ value: 'externref' }, e).value, e);
