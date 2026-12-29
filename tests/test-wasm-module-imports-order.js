// WebAssembly.Module.imports() lists the imports in the order in which the module declares them,
// also when it mixes functions, tables, memories and globals.

import assert from 'neko:assert';

// (module (import "env" "g1" (global i32))
//         (import "env" "t1" (table 1 funcref))
//         (import "env" "f1" (func (result i32)))
//         (import "env" "m" (memory 1))
//         (import "env" "f2" (func (result i32)))
//         (import "env" "t2" (table 1 funcref))
//         (import "env" "g2" (global i32)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 70, 7, 3, 101, 110, 118, 2, 103, 49, 3, 127, 0, 3, 101, 110, 118, 2, 116, 49, 1, 112, 0, 1, 3, 101,
    110, 118, 2, 102, 49, 0, 0, 3, 101, 110, 118, 1, 109, 2, 0, 1, 3, 101, 110, 118, 2, 102, 50, 0, 0, 3,
    101, 110, 118, 2, 116, 50, 1, 112, 0, 1, 3, 101, 110, 118, 2, 103, 50, 3, 127, 0,
]));

assert.deepEqual(
    WebAssembly.Module.imports(module).map(({ module, name, kind }) => `${module} ${name} ${kind}`),
    [
        'env g1 global',
        'env t1 table',
        'env f1 function',
        'env m memory',
        'env f2 function',
        'env t2 table',
        'env g2 global',
    ],
);
