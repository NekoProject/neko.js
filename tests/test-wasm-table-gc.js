// A table has numbers for functions and values, which the garbage collector can't see. So
// whoever can get at such a number keeps what it stands for alive, and all of them are
// collected together (NJS-89).

import assert from 'neko:assert';

const { Instance, Table } = WebAssembly;
const newTable = (...value) => new Table({ element: 'anyfunc', initial: 1 }, ...value);

// Writes its function to the table that it imports. A memory and a global show whether the
// instance is still there.
// (module (import "env" "t" (table $t 1 funcref))
//         (memory 1)
//         (data (i32.const 0) "\4b")
//         (global $g i32 (i32.const 2))
//         (func $f (export "f") (result i32)
//             (i32.add (global.get $g) (i32.load8_u (i32.const 0))))
//         (elem (table $t) (i32.const 0) func $f))
const maker = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    6, 6, 1, 127, 0, 65, 2, 11,
    7, 5, 1, 1, 102, 0, 0,
    9, 9, 1, 2, 0, 65, 0, 11, 0, 1, 0,
    10, 12, 1, 10, 0, 35, 0, 65, 0, 45, 0, 0, 106, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 75,
]));
// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 1 funcref))
//         (func (export "call") (type $number) (call_indirect $t (type $number) (i32.const 0))))
const caller = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 2, 1, 0,
    7, 8, 1, 4, 99, 97, 108, 108, 0, 0,
    10, 9, 1, 7, 0, 65, 0, 17, 0, 0, 11,
]));
const make = t => new Instance(maker, { env: { t } }).exports;
const newCaller = t => new Instance(caller, { env: { t } }).exports;

// (module (table $t (export "t") 1 funcref)
//         (table $values (export "values") 1 externref)
//         (global (export "g") (mut funcref) (ref.null func))
//         (func $f (export "f") (result i32) (i32.const 5))
//         (elem (table $t) (i32.const 0) func $f))
const owner = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 2, 1, 0,
    4, 7, 2, 112, 0, 1, 111, 0, 1,
    6, 6, 1, 112, 1, 208, 112, 11,
    7, 22, 4, 1, 116, 1, 0, 6, 118, 97, 108, 117, 101, 115, 1, 1, 1, 103, 3, 0, 1, 102, 0, 0,
    9, 9, 1, 2, 0, 65, 0, 11, 0, 1, 0,
    10, 6, 1, 4, 0, 65, 5, 11,
]));

// Takes the place of what was freed too early.
function churn() {
    for (let i = 0; i < 50; i++) {
        new Instance(owner).exports.values.set(0, {});
    }
}

async function collect() {
    for (let i = 0; i < 3; i++) {
        // A WeakRef keeps its target until the current job ends.
        await new Promise(resolve => setTimeout(resolve));
        neko.engine.gc.run();
    }

    churn();
}

// What stays alive. Each function drops everything but what it returns.

async function stays(name, drop, expected = 77) {
    const get = drop();

    await collect();
    assert.eq(get(), expected, name);
}

await stays('an instance whose function is in the table that it imports', () => {
    const t = newTable();

    make(t);

    return () => t.get(0)();
});

await stays('the same for another instance that calls it', () => {
    const t = newTable();

    make(t);

    return newCaller(t).call;
});

await stays('an instance whose function JS puts in a table that no instance uses yet', () => {
    const t = newTable(make(newTable()).f);

    return () => newCaller(t).call();
});

await stays('an instance whose function JS puts in a table that instances use', () => {
    const t = newTable();
    const { call } = newCaller(t);

    t.set(0, make(newTable()).f);

    return call;
});

await stays('an instance whose function JS adds to a table', () => {
    const t = newTable();

    newCaller(t);
    t.grow(1, make(newTable()).f);

    return () => t.get(1)();
});

await stays('an instance whose table another one imports', () => newCaller(new Instance(owner).exports.t).call, 5);

await stays('an instance whose function is in a Global of another one', () => {
    const { g } = new Instance(owner).exports;

    g.value = make(newTable()).f;

    return () => g.value();
});

// A module can also pass references as arguments, to a function that it calls through a table.
// (module (type $number (func (result i32)))
//         (table $t 1 funcref)
//         (table $values 1 externref)
//         (func (export "keepFunction") (param funcref)
//             (table.set $t (i32.const 0) (local.get 0)))
//         (func (export "keepValue") (param externref)
//             (table.set $values (i32.const 0) (local.get 0)))
//         (func (export "call") (type $number) (call_indirect $t (type $number) (i32.const 0)))
//         (func (export "value") (result externref) (table.get $values (i32.const 0))))
const keeper = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 17, 4, 96, 0, 1, 127, 96, 1, 112, 0, 96, 1, 111, 0, 96, 0, 1, 111,
    3, 5, 4, 1, 2, 0, 3,
    4, 7, 2, 112, 0, 1, 111, 0, 1,
    7, 43, 4, 12, 107, 101, 101, 112, 70, 117, 110, 99, 116, 105, 111, 110, 0, 0, 9, 107, 101, 101, 112,
    86, 97, 108, 117, 101, 0, 1, 4, 99, 97, 108, 108, 0, 2, 5, 118, 97, 108, 117, 101, 0, 3,
    10, 34, 4, 8, 0, 65, 0, 32, 0, 38, 0, 11, 8, 0, 65, 0, 32, 0, 38, 1, 11, 7, 0, 65, 0, 17, 0, 0, 11,
    6, 0, 65, 0, 37, 1, 11,
]));
// (module (type $takesFunction (func (param funcref)))
//         (type $takesValue (func (param externref)))
//         (import "env" "t" (table $t 2 funcref))
//         (func $f (result i32) (i32.const 8))
//         (elem declare func $f)
//         (func (export "giveFunction")
//             (call_indirect $t (type $takesFunction) (ref.func $f) (i32.const 0)))
//         (func (export "giveValue") (param externref)
//             (call_indirect $t (type $takesValue) (local.get 0) (i32.const 1))))
const giver = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 16, 4, 96, 1, 112, 0, 96, 1, 111, 0, 96, 0, 1, 127, 96, 0, 0,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 2,
    3, 4, 3, 2, 3, 1,
    7, 28, 2, 12, 103, 105, 118, 101, 70, 117, 110, 99, 116, 105, 111, 110, 0, 1, 9, 103, 105, 118, 101,
    86, 97, 108, 117, 101, 0, 2,
    9, 5, 1, 3, 0, 1, 0,
    10, 26, 3, 4, 0, 65, 8, 11, 9, 0, 210, 0, 65, 0, 17, 0, 0, 11, 9, 0, 32, 0, 65, 1, 17, 1, 0, 11,
]));

for (const used of [ false, true ]) {
    const when = used ? 'after' : 'before';
    const give = action => {
        const { keepFunction, keepValue, call, value } = new Instance(keeper).exports;
        const t = new Table({ element: 'anyfunc', initial: 2 });
        const fill = () => [ keepFunction, keepValue ].forEach((f, i) => t.set(i, f));
        let exports;

        if (used) {
            ({ exports } = new Instance(giver, { env: { t } }));
            fill();
        } else {
            fill();
            ({ exports } = new Instance(giver, { env: { t } }));
        }

        action(exports);

        return { call, value };
    };

    await stays(`a function that was passed on, with the table filled ${when} the import`,
        () => give(({ giveFunction }) => giveFunction()).call, 8);
    await stays(`a value that was passed on, with the table filled ${when} the import`,
        () => give(({ giveValue }) => giveValue({ x: 9 })).value, { x: 9 });
}

// What can be collected. Only the native part of an instance holds a function that it
// imports, so a WeakRef to that also tells whether the native parts are gone.

// (module (import "env" "t" (table $t 1 funcref))
//         (import "env" "js" (func $js (result i32)))
//         (table $own (export "own") 1 funcref)
//         (func $f (export "f") (result i32) (call $js))
//         (elem (table $own) (i32.const 0) func $f))
const importer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 20, 2, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 2, 1, 0,
    4, 4, 1, 112, 0, 1,
    7, 11, 2, 3, 111, 119, 110, 1, 1, 1, 102, 0, 1,
    9, 9, 1, 2, 1, 65, 0, 11, 0, 1, 1,
    10, 6, 1, 4, 0, 16, 0, 11,
]));
const link = (t, js) => new Instance(importer, { env: { t, js } }).exports;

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

await goes('a table and the instance that imports it', () => {
    const js = newFunction();

    link(newTable(), js);

    return js;
});

await goes('a table and two instances', () => {
    const js = newFunction();
    const t = newTable();

    t.set(0, link(t, js).f);
    newCaller(t);

    return js;
});

await goes('two instances with functions in the tables of each other', () => {
    const js = newFunction();
    const a = link(newTable(), js);
    const b = link(newTable(), js);

    a.own.set(0, b.f);
    b.own.set(0, a.f);

    return js;
});

await goes('an instance that imports a function which holds the table', () => {
    const t = newTable();
    const js = newFunction(t);

    link(t, js);

    return js;
});

await goes('a table whose function belongs to an instance that imports a function which holds the table', () => {
    const t = newTable();
    const js = newFunction(t);

    t.set(0, link(newTable(), js).f);
    newCaller(t);

    return js;
});

await goes('a Global and the instance whose function it has', () => {
    const { g } = new Instance(owner).exports;
    const js = newFunction(g);

    g.value = link(newTable(), js).f;

    return js;
});

await goes('a value in an exported table that holds the table', () => {
    const { values } = new Instance(owner).exports;
    const value = { values };

    values.set(0, value);

    return value;
});

{
    const { f } = make(newTable());

    await goes('a table with the function of an instance that stays', () => {
        const js = newFunction();
        const t = newTable(f);

        link(t, js);
        t.set(0, f);

        return js;
    });
    assert.eq(f(), 77);
}

{
    const t = new Table({ element: 'externref', initial: 1 });

    await goes('values that JS has replaced in a table that no instance uses', () => {
        const value = {};

        t.set(0, value);
        t.set(0, null);

        return value;
    });
}
