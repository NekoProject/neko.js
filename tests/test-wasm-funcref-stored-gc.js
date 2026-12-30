// A function in a table or a global keeps its instance in memory, whoever has written it there,
// and although nothing else has the function or its instance any more (NJS-485).

import assert from 'neko:assert';

const { Global, Instance, Table } = WebAssembly;

// The memory shows whether the instance is still there. Each exported function writes $f to the
// table or to the global.
// (module (import "env" "t" (table $t 1 funcref))
//         (import "env" "g" (global $g (mut funcref)))
//         (memory 1)
//         (data (i32.const 0) "\4b")
//         (table $own 1 funcref)
//         (func $f (export "f") (result i32) (i32.add (i32.const 2) (i32.load8_u (i32.const 0))))
//         (elem $e func $f)
//         (func (export "table.set") (table.set $t (i32.const 0) (ref.func $f)))
//         (func (export "table.fill") (table.fill $t (i32.const 0) (ref.func $f) (i32.const 1)))
//         (func (export "table.copy")
//             (table.set $own (i32.const 0) (ref.func $f))
//             (table.copy $t $own (i32.const 0) (i32.const 0) (i32.const 1)))
//         (func (export "table.init")
//             (table.init $t $e (i32.const 0) (i32.const 0) (i32.const 1)))
//         (func (export "table.grow") (drop (table.grow $t (ref.func $f) (i32.const 9))))
//         (func (export "global.set") (global.set $g (ref.func $f))))
const writer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 20, 2, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1, 3, 101, 110, 118, 1, 103, 3, 112, 1,
    3, 8, 7, 0, 1, 1, 1, 1, 1, 1,
    4, 4, 1, 112, 0, 1,
    5, 3, 1, 0, 1,
    7, 82, 7, 1, 102, 0, 0, 9, 116, 97, 98, 108, 101, 46, 115, 101, 116, 0, 1, 10, 116, 97, 98, 108,
    101, 46, 102, 105, 108, 108, 0, 2, 10, 116, 97, 98, 108, 101, 46, 99, 111, 112, 121, 0, 3, 10, 116,
    97, 98, 108, 101, 46, 105, 110, 105, 116, 0, 4, 10, 116, 97, 98, 108, 101, 46, 103, 114, 111, 119,
    0, 5, 10, 103, 108, 111, 98, 97, 108, 46, 115, 101, 116, 0, 6,
    9, 5, 1, 1, 0, 1, 0,
    10, 83, 7, 10, 0, 65, 2, 65, 0, 45, 0, 0, 106, 11, 8, 0, 65, 0, 210, 0, 38, 0, 11, 11, 0, 65, 0,
    210, 0, 65, 1, 252, 17, 0, 11, 18, 0, 65, 0, 210, 0, 38, 1, 65, 0, 65, 0, 65, 1, 252, 14, 0, 1, 11,
    12, 0, 65, 0, 65, 0, 65, 1, 252, 12, 0, 0, 11, 10, 0, 210, 0, 65, 9, 252, 15, 0, 26, 11, 6, 0, 210,
    0, 36, 0, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 75,
]));
// (module (import "env" "t" (table $t 1 funcref))
//         (memory 1)
//         (data (i32.const 0) "\4b")
//         (func $f (result i32) (i32.add (i32.const 2) (i32.load8_u (i32.const 0))))
//         (elem (table $t) (i32.const 0) func $f))
const segment = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    9, 9, 1, 2, 0, 65, 0, 11, 0, 1, 0,
    10, 12, 1, 10, 0, 65, 2, 65, 0, 45, 0, 0, 106, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 75,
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
const newWriter = (t = newTable(), g = newGlobal()) => new Instance(writer, { env: { t, g } }).exports;
const last = t => t.get(t.length - 1);

async function collect() {
    for (let i = 0; i < 3; i++) {
        // Lets go of what the current job still has.
        await new Promise(resolve => setTimeout(resolve));
        neko.engine.gc.run();
    }

    // Takes the place of what was freed too early.
    for (let i = 0; i < 100; i++) {
        new Instance(junk);
    }
}

// Each function drops everything but the table or the Global that it returns.
const cases = {
    'new Table()': () => newTable(newWriter().f),
    'Table.set()': () => {
        const t = newTable();

        t.set(0, newWriter().f);

        return t;
    },
    'Table.grow()': () => {
        const t = newTable();

        t.grow(9, newWriter().f);

        return t;
    },
    'an element segment': () => {
        const t = newTable();

        new Instance(segment, { env: { t } });

        return t;
    },
    'new Global()': () => newGlobal(newWriter().f),
    'Global.value': () => {
        const g = newGlobal();

        g.value = newWriter().f;

        return g;
    },
    'global.set': () => {
        const g = newGlobal();

        newWriter(newTable(), g)['global.set']();

        return g;
    },
    'both, and then only the Global': () => {
        const { f } = newWriter();
        const t = newTable(f);
        const g = newGlobal(f);

        t.set(0, null);

        return g;
    },
    'both, and then only the table': () => {
        const { f } = newWriter();
        const t = newTable(f);
        const g = newGlobal(f);

        g.value = null;

        return t;
    },
    'the table, twice': () => {
        const { f } = newWriter();
        const t = newTable(f);

        t.set(0, f);

        return t;
    },
};

for (const name of [ 'table.set', 'table.fill', 'table.copy', 'table.init', 'table.grow' ]) {
    cases[name] = () => {
        const t = newTable();

        newWriter(t)[name]();

        return t;
    };
}

const kept = Object.entries(cases).map(([ name, store ]) => [ name, store() ]);

await collect();

for (const [ name, holder ] of kept) {
    const f = holder instanceof Global ? holder.value : last(holder);

    assert.eq(f(), 77, name);
}
