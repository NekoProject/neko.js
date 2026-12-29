// Only null and WebAssembly functions can be passed as a funcref. Anything else is a
// TypeError, and the function doesn't run (NJS-384).

import assert from 'neko:assert';

// (module (global $calls (export "calls") (mut i32) (i32.const 0))
//         (func $count (global.set $calls (i32.add (global.get $calls) (i32.const 1))))
//         (func (export "one") (param funcref) (call $count))
//         (func (export "second") (param i32 funcref i32) (result i32) (call $count) (local.get 2))
//         (func (export "value") (param externref funcref) (result externref)
//             (call $count) (local.get 0)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 21, 4, 96, 0, 0, 96, 1, 112, 0, 96, 3, 127, 112, 127, 1, 127, 96, 2, 111, 112, 1, 111,
    3, 5, 4, 0, 1, 2, 3,
    6, 6, 1, 127, 1, 65, 0, 11,
    7, 32, 4, 5, 99, 97, 108, 108, 115, 3, 0, 3, 111, 110, 101, 0, 1, 6, 115, 101, 99, 111, 110, 100, 0,
    2, 5, 118, 97, 108, 117, 101, 0, 3,
    10, 30, 4, 9, 0, 35, 0, 65, 1, 106, 36, 0, 11, 4, 0, 16, 0, 11, 6, 0, 16, 0, 32, 2, 11, 6, 0, 16, 0,
    32, 0, 11,
]));
const { calls, one, second, value } = new WebAssembly.Instance(module).exports;
const others = [
    undefined, 0, 1n, true, 'one', Symbol('one'), {}, [], { instance: null, index: 0 },
    () => 1, class {}, one.bind(null), new Proxy(one, {}), Object.create(one),
];

for (const other of others) {
    const name = typeof other === 'object' ? JSON.stringify(other) : String(other);

    assert.throws(() => one(other), TypeError, name);
    assert.throws(() => second(1, other, 2), TypeError, `${name} as the second argument`);
    assert.throws(() => value({}, other), TypeError, `${name} after a value`);
}

assert.throws(() => one(), TypeError, 'a missing argument');
assert.throws(() => second(1), TypeError, 'a missing second argument');
assert.eq(calls.value, 0, 'nothing has run');

// The arguments are converted from the first one to the last one.
const log = [];
const number = (name, error) => ({
    valueOf() {
        log.push(name);

        if (error) {
            throw new RangeError(name);
        }

        return 5;
    },
});

assert.throws(() => second(number('a', true), {}, number('b')), RangeError);
assert.throws(() => second(number('c'), {}, number('d')), TypeError);
assert.eq(log, [ 'a', 'c' ]);
assert.eq(calls.value, 0);

assert.eq(second(number('e'), null, number('f')), 5);
assert.eq(second(1, one, 2), 2);
assert.eq(log, [ 'a', 'c', 'e', 'f' ]);
assert.is(value(others, null), others);
one(null);
assert.eq(calls.value, 4);
