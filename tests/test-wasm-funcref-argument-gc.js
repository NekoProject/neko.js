// An instance can store a funcref that it gets as an argument in its tables and globals, where
// the garbage collector doesn't see it. These keep the function alive, but both instances can
// still be collected together (NJS-384).

import assert from 'neko:assert';

const { Instance, Table } = WebAssembly;

// A memory and a global show whether the instance is still there. It imports a function
// because only its native part holds that.
// (module (import "env" "js" (func $js (result i32)))
//         (memory 1)
//         (data (i32.const 0) "\4b")
//         (global $g i32 (i32.const 2))
//         (func (export "f") (result i32)
//             (i32.add (global.get $g) (i32.load8_u (i32.const 0))))
//         (func (export "id") (param funcref) (result funcref) (local.get 0)))
const maker = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 10, 2, 96, 0, 1, 127, 96, 1, 112, 1, 112,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 3, 2, 0, 1,
    5, 3, 1, 0, 1,
    6, 6, 1, 127, 0, 65, 2, 11,
    7, 10, 2, 1, 102, 0, 1, 2, 105, 100, 0, 2,
    10, 17, 2, 10, 0, 35, 0, 65, 0, 45, 0, 0, 106, 11, 4, 0, 32, 0, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 75,
]));
// (module (type $number (func (result i32)))
//         (type $id (func (param funcref) (result funcref)))
//         (import "env" "js" (func $js (result i32)))
//         (table $t 1 funcref)
//         (global $g (mut funcref) (ref.null func))
//         (func (export "keep") (param funcref) (table.set $t (i32.const 0) (local.get 0)))
//         (func (export "keepInGlobal") (param funcref) (global.set $g (local.get 0)))
//         (func (export "call") (result i32) (call_indirect $t (type $number) (i32.const 0)))
//         (func (export "get") (result funcref) (global.get $g))
//         (func (export "keepResult") (param funcref)
//             (table.set $t (i32.const 0)
//                 (call_indirect $t (type $id) (local.get 0) (i32.const 0)))))
const keeper = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 18, 4, 96, 0, 1, 127, 96, 1, 112, 1, 112, 96, 1, 112, 0, 96, 0, 1, 112,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 6, 5, 2, 2, 0, 3, 2,
    4, 4, 1, 112, 0, 1,
    6, 6, 1, 112, 1, 208, 112, 11,
    7, 49, 5, 4, 107, 101, 101, 112, 0, 1, 12, 107, 101, 101, 112, 73, 110, 71, 108, 111, 98, 97, 108,
    0, 2, 4, 99, 97, 108, 108, 0, 3, 3, 103, 101, 116, 0, 4, 10, 107, 101, 101, 112, 82, 101, 115, 117,
    108, 116, 0, 5,
    10, 44, 5, 8, 0, 65, 0, 32, 0, 38, 0, 11, 6, 0, 32, 0, 36, 0, 11, 7, 0, 65, 0, 17, 0, 0, 11, 4, 0,
    35, 0, 11, 13, 0, 65, 0, 32, 0, 65, 0, 17, 1, 0, 38, 0, 11,
]));
// (module (type $keep (func (param funcref)))
//         (table $t (export "t") 1 funcref)
//         (func (export "give") (param funcref)
//             (call_indirect $t (type $keep) (local.get 0) (i32.const 0))))
const giver = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 1, 112, 0,
    3, 2, 1, 0,
    4, 4, 1, 112, 0, 1,
    7, 12, 2, 1, 116, 1, 0, 4, 103, 105, 118, 101, 0, 0,
    10, 11, 1, 9, 0, 32, 0, 65, 0, 17, 0, 0, 11,
]));
const make = (js = () => 0) => new Instance(maker, { env: { js } }).exports;
const newKeeper = (js = () => 0) => new Instance(keeper, { env: { js } }).exports;

async function collect() {
    for (let i = 0; i < 3; i++) {
        // A WeakRef keeps its target until the current job ends.
        await new Promise(resolve => setTimeout(resolve));
        neko.engine.gc.run();
    }

    // Takes the place of what was freed too early.
    for (let i = 0; i < 50; i++) {
        new Instance(giver);
    }
}

// Each function drops everything but what it returns.
async function stays(name, drop) {
    const call = drop();

    await collect();
    assert.eq(call(), 77, name);
}

await stays('the instance of a function in a table', () => {
    const { keep, call } = newKeeper();

    keep(make().f);

    return call;
});

await stays('the instance of a function in a global', () => {
    const { keepInGlobal, get } = newKeeper();

    keepInGlobal(make().f);

    return () => get()();
});

await stays('the instance of a function that was passed on to another instance', () => {
    const { keep, call } = newKeeper();
    const { t, give } = new Instance(giver).exports;

    t.set(0, keep);
    give(make().f);

    return call;
});

await stays('the instance of a function that a function of a third one returned', () => {
    const { keep, keepResult, call } = newKeeper();

    keep(make().id);
    keepResult(make().f);

    return call;
});

await stays('the instance of a function that was returned to JS', () => make().id(make().f));

async function goes(name, create) {
    const refs = [];

    for (let i = 0; i < 10; i++) {
        refs.push(new WeakRef(create()));
    }

    await collect();
    assert.ok(refs.every(ref => ref.deref() === undefined), name);
}

// Not the same function each time, and it can hold something.
const newFunction = held => () => (held ? 1 : 0);

await goes('an instance and the one whose function it has', () => {
    const js = newFunction();

    newKeeper(js).keep(make(js).f);

    return js;
});

await goes('two instances with functions of each other', () => {
    const js = newFunction();
    const a = newKeeper(js);
    const b = newKeeper(js);

    a.keep(b.keep);
    b.keep(a.keep);

    return js;
});

await goes('an instance that has its own function', () => {
    const js = newFunction();
    const { keep } = newKeeper(js);

    keep(keep);

    return js;
});

await goes('an instance that imports a function which holds the other one', () => {
    const { keep, call } = newKeeper();
    const js = newFunction(call);

    keep(make(js).f);

    return js;
});

{
    // A table that JS keeps doesn't have the function, so it doesn't matter.
    const t = new Table({ element: 'anyfunc', initial: 1 });

    await goes('the instance of a function that was only passed to one which is gone', () => {
        const js = newFunction(t);
        const { f } = make(js);

        newKeeper(js).keep(f);

        return js;
    });
    assert.is(t.get(0), null);
}
