// The function in a Global of type funcref that a module imports keeps its instance alive for as
// long as somebody can call it. After that, the instances can be collected, also if they refer to
// each other (NJS-380).

import assert from 'neko:assert';

const { Global, Instance, Table } = WebAssembly;

// The memory of an instance shows whether it is still there. It imports a function because only
// its native part holds that.
// (module (type $number (func (result i32)))
//         (import "env" "js" (func))
//         (memory 1)
//         (data (i32.const 0) "\4b")
//         (table $t 1 funcref)
//         (global $g (export "g") (mut funcref) (ref.null func))
//         (global (export "constant") funcref (ref.func $f))
//         (func $f (export "f") (result i32) (i32.add (i32.const 2) (i32.load8_u (i32.const 0))))
//         (func (export "store") (param funcref) (global.set $g (local.get 0)))
//         (func (export "storeOwn") (global.set $g (ref.func $f)))
//         (func (export "call") (result i32)
//             (table.set $t (i32.const 0) (global.get $g))
//             (call_indirect $t (type $number) (i32.const 0))))
const maker = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 12, 3, 96, 0, 1, 127, 96, 0, 0, 96, 1, 112, 0,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 1,
    3, 5, 4, 0, 2, 1, 0,
    4, 4, 1, 112, 0, 1,
    5, 3, 1, 0, 1,
    6, 11, 2, 112, 1, 208, 112, 11, 112, 0, 210, 1, 11,
    7, 46, 6, 1, 103, 3, 0, 8, 99, 111, 110, 115, 116, 97, 110, 116, 3, 1, 1, 102, 0, 1, 5, 115, 116,
    111, 114, 101, 0, 2, 8, 115, 116, 111, 114, 101, 79, 119, 110, 0, 3, 4, 99, 97, 108, 108, 0, 4,
    10, 40, 4, 10, 0, 65, 2, 65, 0, 45, 0, 0, 106, 11, 6, 0, 32, 0, 36, 0, 11, 6, 0, 210, 1, 36, 0, 11,
    13, 0, 65, 0, 35, 0, 38, 0, 65, 0, 17, 0, 0, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 75,
]));
// (module (type $number (func (result i32)))
//         (type $store (func (param funcref)))
//         (import "env" "js" (func))
//         (import "env" "g" (global $g (mut funcref)))
//         (memory 1)
//         (data (i32.const 0) "\4b")
//         (table $t 1 funcref)
//         (func $f (export "f") (result i32) (i32.add (i32.const 2) (i32.load8_u (i32.const 0))))
//         (func (export "storeOwn") (global.set $g (ref.func $f)))
//         (func (export "call") (result i32)
//             (table.set $t (i32.const 0) (global.get $g))
//             (call_indirect $t (type $number) (i32.const 0)))
//         (func (export "give")
//             (table.set $t (i32.const 0) (global.get $g))
//             (call_indirect $t (type $store) (ref.func $f) (i32.const 0))))
const user = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 12, 3, 96, 0, 1, 127, 96, 1, 112, 0, 96, 0, 0,
    2, 19, 2, 3, 101, 110, 118, 2, 106, 115, 0, 2, 3, 101, 110, 118, 1, 103, 3, 112, 1,
    3, 5, 4, 0, 2, 0, 2,
    4, 4, 1, 112, 0, 1,
    5, 3, 1, 0, 1,
    7, 30, 4, 1, 102, 0, 1, 8, 115, 116, 111, 114, 101, 79, 119, 110, 0, 2, 4, 99, 97, 108, 108, 0, 3,
    4, 103, 105, 118, 101, 0, 4,
    10, 49, 4, 10, 0, 65, 2, 65, 0, 45, 0, 0, 106, 11, 6, 0, 210, 1, 36, 0, 11, 13, 0, 65, 0, 35, 0, 38,
    0, 65, 0, 17, 0, 0, 11, 15, 0, 65, 0, 35, 0, 38, 0, 210, 1, 65, 0, 17, 1, 0, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 75,
]));
// The same with an immutable global.
// (module (type $number (func (result i32)))
//         (type $store (func (param funcref)))
//         (import "env" "js" (func))
//         (import "env" "g" (global $g funcref))
//         (memory 1)
//         (data (i32.const 0) "\4b")
//         (table $t 1 funcref)
//         (func $f (export "f") (result i32) (i32.add (i32.const 2) (i32.load8_u (i32.const 0))))
//         (func (export "call") (result i32)
//             (table.set $t (i32.const 0) (global.get $g))
//             (call_indirect $t (type $number) (i32.const 0)))
//         (func (export "give")
//             (table.set $t (i32.const 0) (global.get $g))
//             (call_indirect $t (type $store) (ref.func $f) (i32.const 0))))
const reader = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 12, 3, 96, 0, 1, 127, 96, 1, 112, 0, 96, 0, 0,
    2, 19, 2, 3, 101, 110, 118, 2, 106, 115, 0, 2, 3, 101, 110, 118, 1, 103, 3, 112, 0,
    3, 4, 3, 0, 0, 2,
    4, 4, 1, 112, 0, 1,
    5, 3, 1, 0, 1,
    7, 19, 3, 1, 102, 0, 1, 4, 99, 97, 108, 108, 0, 2, 4, 103, 105, 118, 101, 0, 3,
    10, 42, 3, 10, 0, 65, 2, 65, 0, 45, 0, 0, 106, 11, 13, 0, 65, 0, 35, 0, 38, 0, 65, 0, 17, 0, 0, 11,
    15, 0, 65, 0, 35, 0, 38, 0, 210, 1, 65, 0, 17, 1, 0, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 75,
]));
// The second element segment doesn't fit into a table of one element.
// (module (import "env" "g" (global $g funcref))
//         (import "env" "t" (table $t 1 funcref))
//         (elem (table $t) (i32.const 0) funcref (global.get $g))
//         (elem (table $t) (i32.const 1) funcref (global.get $g)))
const failing = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 20, 2, 3, 101, 110, 118, 1, 103, 3, 112, 0, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    9, 21, 2, 6, 0, 65, 0, 11, 112, 1, 35, 0, 11, 6, 0, 65, 1, 11, 112, 1, 35, 0, 11,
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
const newGlobal = (f, mutable = true) => new Global({ value: 'funcref', mutable }, f);
const newTable = () => new Table({ element: 'anyfunc', initial: 1 });
const newMaker = (js = () => {}) => new Instance(maker, { env: { js } }).exports;
const newUser = (g, js = () => {}) => new Instance(user, { env: { g, js } }).exports;
const newReader = (g, js = () => {}) => new Instance(reader, { env: { g, js } }).exports;

function fail(g, t) {
    assert.throws(() => new Instance(failing, { env: { g, t } }));
}

async function collect() {
    for (let i = 0; i < 3; i++) {
        // A WeakRef keeps its target until the current job ends.
        await new Promise(resolve => setTimeout(resolve));
        neko.engine.gc.run();
    }

    // Takes the place of what was freed too early.
    for (let i = 0; i < 30; i++) {
        new Instance(junk);
    }
}

// Each function drops everything but the function that it returns, which gives 77.
const cases = {
    'only an instance that imports the Global is left': () => newUser(newGlobal(newMaker().f)).call,
    'only the Global is left': () => {
        const g = newGlobal(null);

        newUser(g);
        g.value = newMaker().f;

        return () => g.value();
    },
    'only the Global is left, whose function the importer stored': () => {
        const g = newGlobal(null);

        newUser(g).storeOwn();

        return () => g.value();
    },
    'only another instance that imports it is left': () => {
        const g = newGlobal(null);
        const { call } = newUser(g);

        newUser(g).storeOwn();

        return call;
    },
    'only the instance that exports the Global is left': () => {
        const { g, call } = newMaker();

        newUser(g).storeOwn();

        return call;
    },
    'only an instance that imports the Global of another one is left': () => {
        const { g, storeOwn } = newMaker();

        storeOwn();

        return newUser(g).call;
    },
    'only an instance that imports an immutable one is left': () => newReader(newGlobal(newMaker().f, false)).call,
    'the instance got the function without a Global': () => newReader(newMaker().f).call,
    'the immutable Global is that of another instance': () => newReader(newMaker().constant).call,
    'only the instance is left whose function got another one': () => {
        const { store, call } = newMaker();

        newUser(newGlobal(store)).give();

        return call;
    },
    'the same with an immutable Global': () => {
        const { store, call } = newMaker();

        newReader(newGlobal(store, false)).give();

        return call;
    },
    'the same without a Global': () => {
        const { store, call } = newMaker();

        newReader(store).give();

        return call;
    },
    'only the table is left after a failed instantiation': () => {
        const t = newTable();

        fail(newMaker().f, t);

        return () => t.get(0)();
    },
};
const calls = Object.entries(cases).map(([ name, drop ]) => [ name, drop() ]);

await collect();

for (const [ name, call ] of calls) {
    assert.eq(call(), 77, name);
}

// `create` gets a function for the instances to import, which has to go with them, and returns
// whatever stays meanwhile.
async function goes(name, create) {
    const all = Array.from({ length: 10 }, () => {
        const js = () => {};

        return { ref: new WeakRef(js), kept: create(js) };
    });

    await collect();
    assert.eq(all.filter(({ ref }) => ref.deref() !== undefined).length, 0, name);
}

await goes('instances with functions of each other', js => {
    const { f, store } = newMaker(js);
    const g = newGlobal(store);
    const a = newUser(g, js);
    const b = newUser(g, js);

    a.give();
    b.give();
    b.storeOwn();
    newReader(store, js).give();
    newReader(newGlobal(f, false), js);
});

await goes('an instance that exports the Global, and one that imports it', js => {
    const { g, storeOwn } = newMaker(js);

    storeOwn();
    newUser(g, js).storeOwn();
});

await goes('the instance of a function after a failed instantiation', js => {
    const t = newTable();

    fail(newMaker(js).store, t);
});

await goes('an instance with a copy of a function that is still there', js => {
    const { f } = newMaker();

    newReader(f, js);
    newReader(newGlobal(f, false), js);

    return f;
});
