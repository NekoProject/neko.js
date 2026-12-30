// An active segment that doesn't fit into the memory or table is a RuntimeError, as in Node.js,
// and not a LinkError (NJS-486).

import assert from 'neko:assert';

const { Instance, LinkError, Memory, Module, RuntimeError, Table } = WebAssembly;

// (module (import "env" "at" (global $at i32))
//         (memory 1)
//         (data (global.get $at) "ab"))
const data = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 11, 1, 3, 101, 110, 118, 2, 97, 116, 3, 127, 0,
    5, 3, 1, 0, 1,
    11, 8, 1, 0, 35, 0, 11, 2, 97, 98,
]);
// (module (import "env" "at" (global $at i32))
//         (table 3 funcref)
//         (func $f)
//         (elem (global.get $at) $f $f))
const elements = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 11, 1, 3, 101, 110, 118, 2, 97, 116, 3, 127, 0,
    3, 2, 1, 0,
    4, 4, 1, 112, 0, 3,
    9, 8, 1, 0, 35, 0, 11, 2, 0, 0,
    10, 4, 1, 2, 0, 11,
]);

for (const [ name, bytes, last ] of [ [ 'data', data, 65534 ], [ 'elements', elements, 1 ] ]) {
    const module = new Module(bytes);

    assert.ok(new Instance(module, { env: { at: last } }), `${name}: the segment fits`);

    for (const at of [ last + 1, last + 2, last + 3, -1 ]) {
        const imports = { env: { at } };

        assert.throws(() => new Instance(module, imports), RuntimeError, `${name} at ${at}`);

        const error = await WebAssembly.instantiate(bytes, imports).then(() => null, e => e);

        assert.ok(error instanceof RuntimeError, `${name} at ${at}, instantiate()`);
    }

    assert.throws(() => new Instance(module, { env: {} }), LinkError, `${name}: the import is missing`);
}

// (module (import "env" "m" (memory 1))
//         (data (i32.const 65536) "x"))
const importsMemory = new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 109, 2, 0, 1,
    11, 9, 1, 0, 65, 128, 128, 4, 11, 1, 120,
]));
// (module (import "env" "t" (table 1 funcref))
//         (func $f)
//         (elem (i32.const 1) $f))
const importsTable = new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 2, 1, 0,
    9, 7, 1, 0, 65, 1, 11, 1, 0,
    10, 4, 1, 2, 0, 11,
]));

// The size of what is imported counts, not the one that the module declares.
assert.throws(() => new Instance(importsMemory, { env: { m: new Memory({ initial: 1 }) } }), RuntimeError);
assert.ok(new Instance(importsMemory, { env: { m: new Memory({ initial: 2 }) } }));
assert.throws(() => new Instance(importsMemory, { env: { m: new Memory({ initial: 0 }) } }), LinkError);

assert.throws(() => new Instance(importsTable, { env: { t: new Table({ element: 'anyfunc', initial: 1 }) } }), RuntimeError);
assert.ok(new Instance(importsTable, { env: { t: new Table({ element: 'anyfunc', initial: 2 }) } }));
assert.throws(() => new Instance(importsTable, { env: { t: new Table({ element: 'anyfunc', initial: 0 }) } }), LinkError);
