// An instance only stays in memory for as long as somebody can still use it. A function that is
// in a table or a global keeps its instance, but only until something else replaces it, and
// nothing keeps the instances that merely import these (NJS-485).

import assert from 'neko:assert';

const { Global, Instance, Table } = WebAssembly;

// Every module imports a function because only the native part of its instance holds that. So a
// WeakRef to it tells whether the instance is gone.
// (module (import "env" "js" (func))
//         (func (export "f") (result i32) (i32.const 5))
//         (func (export "take") (param funcref))
//         (func (export "give") (result funcref) (ref.null func)))
const provider = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 16, 4, 96, 0, 0, 96, 0, 1, 127, 96, 1, 112, 0, 96, 0, 1, 112,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 4, 3, 1, 2, 3,
    7, 19, 3, 1, 102, 0, 1, 4, 116, 97, 107, 101, 0, 2, 4, 103, 105, 118, 101, 0, 3,
    10, 14, 3, 4, 0, 65, 5, 11, 2, 0, 11, 4, 0, 208, 112, 11,
]));
// (module (import "env" "js" (func))
//         (import "env" "t" (table 1 funcref))
//         (import "env" "g" (global (mut funcref)))
//         (func (export "take") (param funcref)))
const user = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 1, 112, 0,
    2, 29, 3, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1, 3, 101, 110,
    118, 1, 103, 3, 112, 1,
    3, 2, 1, 1,
    7, 8, 1, 4, 116, 97, 107, 101, 0, 1,
    10, 4, 1, 2, 0, 11,
]));
// (module (import "env" "js" (func))
//         (import "env" "g" (global funcref)))
const reader = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 19, 2, 3, 101, 110, 118, 2, 106, 115, 0, 0, 3, 101, 110, 118, 1, 103, 3, 112, 0,
]));
// (module (import "env" "js" (func))
//         (global (export "g") (mut funcref) (ref.null func))
//         (global funcref (ref.func $f))
//         (func $f (export "f") (result i32) (i32.const 5)))
const owner = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 0, 96, 0, 1, 127,
    2, 10, 1, 3, 101, 110, 118, 2, 106, 115, 0, 0,
    3, 2, 1, 1,
    6, 11, 2, 112, 1, 208, 112, 11, 112, 0, 210, 1, 11,
    7, 9, 2, 1, 103, 3, 0, 1, 102, 0, 1,
    10, 6, 1, 4, 0, 65, 5, 11,
]));
// Each function replaces what is in the table or in the global.
// (module (import "env" "t" (table $t 1 funcref))
//         (import "env" "g" (global $g (mut funcref)))
//         (table $own 1 funcref)
//         (func $f (result i32) (i32.const 6))
//         (elem $e func $f)
//         (func (export "table.set") (table.set $t (i32.const 0) (ref.func $f)))
//         (func (export "table.fill") (table.fill $t (i32.const 0) (ref.func $f) (i32.const 1)))
//         (func (export "table.copy")
//             (table.set $own (i32.const 0) (ref.func $f))
//             (table.copy $t $own (i32.const 0) (i32.const 0) (i32.const 1)))
//         (func (export "table.init")
//             (table.init $t $e (i32.const 0) (i32.const 0) (i32.const 1)))
//         (func (export "global.set") (global.set $g (ref.func $f))))
const editor = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 20, 2, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1, 3, 101, 110, 118, 1, 103, 3, 112, 1,
    3, 7, 6, 0, 1, 1, 1, 1, 1,
    4, 4, 1, 112, 0, 1,
    7, 65, 5, 9, 116, 97, 98, 108, 101, 46, 115, 101, 116, 0, 1, 10, 116, 97, 98, 108, 101, 46, 102,
    105, 108, 108, 0, 2, 10, 116, 97, 98, 108, 101, 46, 99, 111, 112, 121, 0, 3, 10, 116, 97, 98, 108,
    101, 46, 105, 110, 105, 116, 0, 4, 10, 103, 108, 111, 98, 97, 108, 46, 115, 101, 116, 0, 5,
    9, 5, 1, 1, 0, 1, 0,
    10, 66, 6, 4, 0, 65, 6, 11, 8, 0, 65, 0, 210, 0, 38, 0, 11, 11, 0, 65, 0, 210, 0, 65, 1, 252, 17, 0,
    11, 18, 0, 65, 0, 210, 0, 38, 1, 65, 0, 65, 0, 65, 1, 252, 14, 0, 1, 11, 12, 0, 65, 0, 65, 0, 65, 1,
    252, 12, 0, 0, 11, 6, 0, 210, 0, 36, 0, 11,
]));
// (module (import "env" "t" (table $t 1 funcref))
//         (func $f (result i32) (i32.const 6))
//         (elem (table $t) (i32.const 0) func $f))
const segment = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 2, 1, 0,
    9, 9, 1, 2, 0, 65, 0, 11, 0, 1, 0,
    10, 6, 1, 4, 0, 65, 6, 11,
]));
const newTable = f => new Table({ element: 'anyfunc', initial: 1 }, f ?? null);
const newGlobal = (f, mutable = true) => new Global({ value: 'funcref', mutable }, f ?? null);
const newProvider = js => new Instance(provider, { env: { js } }).exports;
const newUser = (js, t, g) => new Instance(user, { env: { js, t, g } }).exports;
const newReader = (js, g) => new Instance(reader, { env: { js, g } }).exports;
const newOwner = js => new Instance(owner, { env: { js } }).exports;

async function collect() {
    for (let i = 0; i < 3; i++) {
        // A WeakRef keeps its target until the current job ends.
        await new Promise(resolve => setTimeout(resolve));
        neko.engine.gc.run();
    }
}

// `create` drops everything but what it returns, and gives the instances that have to go a
// function to import.
async function goes(name, create) {
    const all = Array.from({ length: 5 }, () => {
        const js = () => {};

        return { ref: new WeakRef(js), kept: create(js) };
    });

    await collect();
    assert.eq(all.filter(({ ref }) => ref.deref() !== undefined).length, 0, name);
}

// The instance of these functions stays. Only take() and give() could bring back functions of
// the others, but they don't.
const kept = newProvider(() => {});

for (const name of [ 'f', 'take', 'give' ]) {
    const f = kept[name];

    await goes(`an instance that has imported ${name}()`, js => {
        newReader(js, f);
    });
    await goes(`an instance that has imported ${name}() with a Global`, js => {
        newReader(js, newGlobal(f, false));
    });
    await goes(`an instance that got ${name}() as an argument`, js => {
        newUser(js, newTable(), newGlobal()).take(f);
    });
    await goes(`an instance, and the table and the Global that it imported with ${name}()`, js => {
        newUser(js, newTable(f), newGlobal(f));
    });
}

{
    const t = newTable();
    const g = newGlobal();

    await goes('an instance that has imported a table and a Global that are still there', js => {
        newUser(js, t, g);
    });
}

await goes('an instance whose function was in a table that is gone', js => {
    newTable(newProvider(js).f);
});

await goes('an instance whose function was in a Global that is gone', js => {
    newGlobal(newProvider(js).f);
});

await goes('an instance whose function was imported by an instance that is gone', js => {
    newReader(() => {}, newProvider(js).f);
});

await goes('two instances with functions of themselves and of each other in their globals', js => {
    const a = newOwner(js);
    const b = newOwner(js);

    a.g.value = b.f;
    b.g.value = a.f;
});

// Whether instances have imported the table and the Global before must not matter.
for (const isUsed of [ false, true ]) {
    const t = newTable();
    const g = newGlobal();
    const edit = new Instance(editor, { env: { t: isUsed ? t : newTable(), g: isUsed ? g : newGlobal() } });
    const ways = {
        'Table.set()': () => t.set(0, null),
        'Global.value': () => {
            g.value = null;
        },
    };

    if (isUsed) {
        for (const [ name, f ] of Object.entries(edit.exports)) {
            ways[name] = f;
        }
        ways['an element segment'] = () => new Instance(segment, { env: { t } });
    }

    for (const [ name, replace ] of Object.entries(ways)) {
        const isGlobal = name.toLowerCase().startsWith('global');

        await goes(`an instance whose function was replaced with ${name}`, js => {
            const { f } = newProvider(js);

            if (isGlobal) {
                g.value = f;
            } else {
                t.set(0, f);
            }
            replace();
        });

        const f = isGlobal ? g.value : t.get(0);

        assert.eq(f?.() ?? null, /^[TG]/.test(name) ? null : 6, name);
    }
}

assert.eq(kept.f(), 5);
