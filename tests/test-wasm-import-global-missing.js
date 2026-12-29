// JS can replace WebAssembly.Module.imports, which the constructor of Instance uses, so that a
// global import is missing from the list. That is a LinkError, and doesn't stop the process.

import assert from 'neko:assert';

const { Global, Instance, LinkError, Module, Table } = WebAssembly;
const getImports = Module.imports;

function withoutGlobals(fn) {
    Module.imports = module => getImports(module).filter(({ kind }) => kind !== 'global');

    try {
        return fn();
    } finally {
        Module.imports = getImports;
    }
}

// (module (import "env" "g" (global T)))
const types = { i32: 127, i64: 126, f32: 125, f64: 124, externref: 111, funcref: 112 };

for (const [ value, type ] of Object.entries(types)) {
    for (const mutable of [ false, true ]) {
        const module = new Module(new Uint8Array([
            0, 97, 115, 109, 1, 0, 0, 0,
            2, 10, 1, 3, 101, 110, 118, 1, 103, 3, type, Number(mutable),
        ]));
        const link = () => new Instance(module, { env: { g: new Global({ value, mutable }) } });
        const name = `${mutable ? 'mutable ' : ''}${value}`;

        assert.throws(() => withoutGlobals(link), LinkError, name);
        link();
        assert.throws(() => withoutGlobals(link), LinkError, `${name}, after it was there once`);
    }
}

// An element segment writes the function into a table that isn't missing.
// (module (import "env" "g" (global $g funcref))
//         (import "env" "t" (table $t 1 funcref))
//         (elem (table $t) (i32.const 0) funcref (global.get $g)))
const segment = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 20, 2, 3, 101, 110, 118, 1, 103, 3, 112, 0, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    9, 11, 1, 6, 0, 65, 0, 11, 112, 1, 35, 0, 11,
]));
// (module (func (export "f") (result i32) (i32.const 1)))
const definer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 2, 1, 0,
    7, 5, 1, 1, 102, 0, 0,
    10, 6, 1, 4, 0, 65, 1, 11,
]));
{
    const t = new Table({ element: 'anyfunc', initial: 1 });
    const link = (f, table) => new Instance(segment, { env: { g: new Global({ value: 'funcref' }, f), t: table } });

    assert.throws(() => withoutGlobals(() => link(null, t)), LinkError);
    assert.is(t.get(0), null);

    // Now the module was linked to a function, whose instance is gone.
    (() => link(new Instance(definer).exports.f, new Table({ element: 'anyfunc', initial: 1 })))();

    for (let i = 0; i < 3; i++) {
        await new Promise(resolve => setTimeout(resolve));
        neko.engine.gc.run();
    }

    assert.throws(() => withoutGlobals(() => link(null, t)), LinkError);
    assert.is(t.get(0), null);
}
