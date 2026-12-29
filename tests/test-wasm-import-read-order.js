// An Instance reads its imports in the order in which the module declares them, and each import
// gets the value that was read for it, also when the module mixes the kinds of imports.

import assert from 'neko:assert';

// (module (import "env" "g1" (global $g1 i32))
//         (import "env" "t1" (table $t1 1 funcref))
//         (import "env" "f1" (func $f1 (result i32)))
//         (import "env" "m" (memory $m 1))
//         (import "env" "f2" (func $f2 (result i32)))
//         (import "env" "t2" (table $t2 1 funcref))
//         (import "env" "g2" (global $g2 i32))
//         (export "g1" (global $g1)) (export "t1" (table $t1)) (export "f1" (func $f1))
//         (export "m" (memory $m)) (export "f2" (func $f2)) (export "t2" (table $t2))
//         (export "g2" (global $g2)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 70, 7, 3, 101, 110, 118, 2, 103, 49, 3, 127, 0, 3, 101, 110, 118, 2, 116, 49, 1, 112, 0, 1, 3, 101,
    110, 118, 2, 102, 49, 0, 0, 3, 101, 110, 118, 1, 109, 2, 0, 1, 3, 101, 110, 118, 2, 102, 50, 0, 0, 3,
    101, 110, 118, 2, 116, 50, 1, 112, 0, 1, 3, 101, 110, 118, 2, 103, 50, 3, 127, 0,
    7, 35, 7, 2, 103, 49, 3, 0, 2, 116, 49, 1, 0, 2, 102, 49, 0, 0, 1, 109, 2, 0, 2, 102, 50, 0,
    1, 2, 116, 50, 1, 1, 2, 103, 50, 3, 1,
]));

const newTable = () => new WebAssembly.Table({ element: 'anyfunc', initial: 1 });
const values = {
    g1: new WebAssembly.Global({ value: 'i32' }, 1),
    g2: new WebAssembly.Global({ value: 'i32' }, 2),
    t1: newTable(),
    t2: newTable(),
    f1: () => 1,
    f2: () => 2,
    m: new WebAssembly.Memory({ initial: 1 }),
};
const order = [ 'g1', 't1', 'f1', 'm', 'f2', 't2', 'g2' ];

const reads = [];
const env = {};

for (const [ name, value ] of Object.entries(values)) {
    Object.defineProperty(env, name, {
        get() {
            reads.push(name);

            return value;
        },
    });
}

const { exports } = new WebAssembly.Instance(module, { env });

assert.deepEqual(reads, order, 'the imports are read as declared');
assert.eq(exports.f1(), 1, 'the first function');
assert.eq(exports.f2(), 2, 'the second function');

for (const name of [ 'g1', 'g2', 't1', 't2', 'm' ]) {
    assert.eq(exports[name], values[name], `${name} is the object that was passed`);
}
