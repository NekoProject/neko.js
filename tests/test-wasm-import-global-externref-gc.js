// The value in a Global of type externref that a module imports stays for as long as JS or an
// instance can read it, and is collected afterwards (NJS-380).

import assert from 'neko:assert';

const { Global, Instance, Table } = WebAssembly;

// (module (import "env" "js" (func))
//         (import "env" "g" (global $g (mut externref)))
//         (func (export "get") (result externref) (global.get $g))
//         (func (export "set") (param externref) (global.set $g (local.get 0))))
const user = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 12, 3, 96, 0, 0, 96, 0, 1, 111, 96, 1, 111, 0,
    2, 19, 2, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 1, 103, 3, 111, 1,
    3, 3, 2, 1, 2,
    7, 13, 2, 3, 103, 101, 116, 0, 1, 3, 115, 101, 116, 0, 2,
    10, 13, 2, 4, 0, 35, 0, 11, 6, 0, 32, 0, 36, 0, 11,
]));
// (module (import "env" "g" (global $g externref))
//         (table (export "t") 1 externref)
//         (global (export "copy") externref (global.get $g))
//         (global $own (export "own") (mut externref) (global.get $g))
//         (elem (table 0) (i32.const 0) externref (global.get $g))
//         (func (export "get") (result externref) (global.get $g))
//         (func (export "clearOwn") (global.set $own (ref.null extern))))
const reader = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 111, 96, 0, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 111, 0,
    3, 3, 2, 0, 1,
    4, 4, 1, 111, 0, 1,
    6, 11, 2, 111, 0, 35, 0, 11, 111, 1, 35, 0, 11,
    7, 35, 5, 1, 116, 1, 0, 4, 99, 111, 112, 121, 3, 1, 3, 111, 119, 110, 3, 2, 3, 103, 101, 116, 0, 0,
    8, 99, 108, 101, 97, 114, 79, 119, 110, 0, 1,
    9, 11, 1, 6, 0, 65, 0, 11, 111, 1, 35, 0, 11,
    10, 13, 2, 4, 0, 35, 0, 11, 6, 0, 208, 111, 36, 2, 11,
]));
// The second element segment doesn't fit into a table of one element.
// (module (import "env" "g" (global $g externref))
//         (import "env" "t" (table $t 1 externref))
//         (elem (table $t) (i32.const 0) externref (global.get $g))
//         (elem (table $t) (i32.const 1) externref (global.get $g)))
const failing = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 20, 2, 3, 101, 110, 118, 1, 103, 3, 111, 0, 3, 101, 110, 118, 1, 116, 1, 111, 0, 1,
    9, 21, 2, 6, 0, 65, 0, 11, 111, 1, 35, 0, 11, 6, 0, 65, 1, 11, 111, 1, 35, 0, 11,
]));
const newGlobal = (value, mutable = true) => new Global({ value: 'externref', mutable }, value);
const newTable = () => new Table({ element: 'externref', initial: 1 });
const newUser = (g, js = () => {}) => new Instance(user, { env: { g, js } }).exports;
const newReader = g => new Instance(reader, { env: { g } }).exports;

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
    const junk = [];

    for (let i = 0; i < 200; i++) {
        junk.push({ text: 'junk', i });
    }
}

// `drop` drops everything but the function that it returns, which reads the value.
async function stays(name, drop) {
    const value = { text: 'value' };
    const ref = new WeakRef(value);
    const read = drop(value);

    return { name, ref, read };
}

// The value must not stay in a local variable of this module.
async function check(cases) {
    const all = await Promise.all(Object.entries(cases).map(([ name, drop ]) => stays(name, drop)));

    await collect();

    for (const { name, ref, read } of all) {
        const value = read();

        assert.eq(value?.text, 'value', name);
        assert.is(value, ref.deref(), name);
    }
}

await check({
    'only the Global is left, whose value the module stored': value => {
        const g = newGlobal(null);

        newUser(g).set(value);

        return () => g.value;
    },
    'only an instance that imports the Global is left': value => newUser(newGlobal(value)).get,
    'only another instance that imports it is left': value => {
        const g = newGlobal(null);
        const { get } = newUser(g);

        newUser(g).set(value);

        return get;
    },
    'only an instance that imports an immutable one is left': value => newReader(newGlobal(value, false)).get,
    'the instance got the value without a Global': value => newReader(value).get,
    'only a global that starts with the value is left': value => {
        const { copy } = newReader(value);

        return () => copy.value;
    },
    'only the table with the value is left': value => {
        const { t } = newReader(value);

        return () => t.get(0);
    },
    'the instance cleared another global with the value': value => {
        const { get, clearOwn } = newReader(value);

        clearOwn();

        return get;
    },
    'only the table is left after a failed instantiation': value => {
        const t = newTable();

        fail(value, t);

        return () => t.get(0);
    },
    'the Global is left after a failed instantiation': value => {
        const g = newGlobal(value, false);

        fail(g, newTable());

        return () => g.value;
    },
});

// `create` returns the object that has to go, and whatever stays meanwhile.
async function goes(name, create) {
    const all = Array.from({ length: 10 }, () => {
        const [ object, kept ] = create();

        return { ref: new WeakRef(object), kept };
    });

    await collect();
    assert.eq(all.filter(({ ref }) => ref.deref() !== undefined).length, 0, name);
}

await goes('a value that JS replaced', () => {
    const value = {};
    const g = newGlobal(value);
    const { get } = newUser(g);

    g.value = 1;

    return [ value, [ g, get ] ];
});

await goes('a value that the module replaced', () => {
    const value = {};
    const g = newGlobal(value);
    const { set } = newUser(g);

    set(null);

    return [ value, [ g, set ] ];
});

await goes('a value of the module that JS replaced', () => {
    const value = {};
    const g = newGlobal();
    const { set } = newUser(g);

    set(value);
    g.value = undefined;

    return [ value, [ g, set ] ];
});

await goes('the value of a Global that is gone', () => {
    const value = {};

    newUser(newGlobal(value)).set(value);

    return [ value ];
});

await goes('the value of an immutable one', () => {
    const value = {};

    newReader(newGlobal(value, false));
    newReader(value).clearOwn();

    return [ value ];
});

await goes('a value that refers to the Global and to the instance', () => {
    const value = {};

    value.g = newGlobal(value);
    value.exports = newUser(value.g);

    return [ value ];
});

await goes('a value that refers to an instance with a copy', () => {
    const value = {};

    value.exports = newReader(value);

    return [ value ];
});

await goes('a Global that is its own value', () => {
    const g = newGlobal();

    newUser(g);
    g.value = g;

    return [ g ];
});

await goes('a value after a failed instantiation', () => {
    const value = {};
    const t = newTable();

    fail(value, t);
    fail(newGlobal(value, false), t);
    t.set(0, null);

    return [ value, t ];
});

await goes('a value after an import that is no global', () => {
    const value = {};

    assert.throws(() => newUser(value), WebAssembly.LinkError);

    return [ value ];
});

// Unlike with a funcref: an instance can't store anything there that needs it.
await goes('an instance whose Global is still there', () => {
    // Only the native part of the instance holds what it imports.
    const js = () => {};
    const g = newGlobal();

    newUser(g, js);

    return [ js, g ];
});
