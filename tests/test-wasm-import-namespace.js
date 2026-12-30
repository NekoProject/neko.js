// A module that imports from a namespace needs an object with that name, or a function, in the
// import object. Without one, the instantiation throws a TypeError, and a LinkError only if the
// namespace lacks the import (NJS-508).

import assert from 'neko:assert';

const { Instance, instantiate, LinkError, Module } = WebAssembly;

// (module (import NAME "f" (func $f)) (start $f))
const newModule = name => new Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 6 + name.length, 1, name.length, ...new TextEncoder().encode(name), 1, 102, 0, 0,
    8, 1, 0,
]));
const module = newModule('m');

assert.throws(() => new Instance(module), TypeError, 'no import object');
assert.throws(() => new Instance(module, undefined), TypeError, 'undefined as the import object');
assert.throws(() => new Instance(module, {}), TypeError, 'an empty import object');

for (const m of [ undefined, null, 0, 5, '', 'm', true, 1n, Symbol('m') ]) {
    assert.throws(() => new Instance(module, { m }), TypeError, `${String(m)} as the namespace`);
}

for (const m of [ {}, [], () => {}, { f: 1 } ]) {
    assert.throws(() => new Instance(module, { m }), LinkError, 'a namespace without the function');
}

for (const imports of [ undefined, {}, { m: null } ]) {
    const error = await instantiate(module, imports).then(() => null, e => e);

    assert.ok(error instanceof TypeError, 'instantiate() rejects with it');
}

// A class with static methods is a namespace, too.
{
    let calls = 0;

    class Namespace {
        static f() {
            calls++;
        }
    }

    new Instance(module, { m: Namespace });
    assert.eq(calls, 1, 'the static method is imported');
}

// Without an import object, a name that every object inherits is not there either.
for (const name of [ 'constructor', '__proto__', 'toString' ]) {
    assert.throws(() => new Instance(newModule(name)), TypeError, name);
}
