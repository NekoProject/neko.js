// An Instance reads from the import object only what the module imports, once for each import
// (NJS-483).

import assert from 'neko:assert';

const { Instance, Module } = WebAssembly;

const empty = new Module(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0));
// (module (import "a" "f" (func)) (import "b" "f" (func)) (import "a" "g" (func)))
const module = new Module(Uint8Array.of(
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 19, 3, 1, 97, 1, 102, 0, 0, 1, 98, 1, 102, 0, 0, 1, 97, 1, 103, 0, 0,
));
const f = () => {};

function readsOf(module) {
    const reads = [];
    const newNamespace = name => new Proxy({}, {
        get(_, key) {
            reads.push(`${name}.${String(key)}`);

            return f;
        },
    });

    new Instance(module, {
        get a() {
            reads.push('a');

            return newNamespace('a');
        },
        get b() {
            reads.push('b');

            return newNamespace('b');
        },
        get unused() {
            throw new Error('the module does not import this');
        },
    });

    return reads;
}

assert.deepEqual(readsOf(empty), []);
assert.deepEqual(readsOf(module), [ 'a', 'a.f', 'b', 'b.f', 'a', 'a.g' ]);

assert.throws(() => new Instance(empty, null), TypeError, 'null is no import object, whatever the module imports');
