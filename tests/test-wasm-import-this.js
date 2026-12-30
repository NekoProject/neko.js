// A module calls the functions that it imports with `undefined` as `this`, however it reaches
// them (NJS-507).

import assert from 'neko:assert';

// (module
//   (import "m" "f" (func $f))
//   (table 1 funcref)
//   (elem (i32.const 0) $f)
//   (export "f" (func $f))
//   (func (export "call") (call $f))
//   (func (export "indirect") (call_indirect (i32.const 0)))
//   (start $f))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 7, 1, 1, 109, 1, 102, 0, 0,
    3, 3, 2, 0, 0,
    4, 4, 1, 112, 0, 1,
    7, 23, 3,
    1, 102, 0, 0,
    4, 99, 97, 108, 108, 0, 1,
    8, 105, 110, 100, 105, 114, 101, 99, 116, 0, 2,
    8, 1, 0,
    9, 7, 1, 0, 65, 0, 11, 1, 0,
    10, 14, 2,
    4, 0, 16, 0, 11,
    7, 0, 65, 0, 17, 0, 0, 11,
]));

// Calls f in every way, and returns what `this` was each time.
function collect(newFunction) {
    const seen = [];
    const { exports } = new WebAssembly.Instance(module, { m: { f: newFunction(seen) } });

    exports.call();
    exports.indirect();
    exports.f();
    exports.f.call({});

    return seen;
}

const strict = collect(seen => function() {
    seen.push(this);
});

assert.eq(strict.length, 5, 'the start function and four calls');
assert.ok(strict.every(value => value === undefined), 'a strict function gets undefined');

// As for any call without a receiver, a sloppy function sees the global object instead.
const sloppy = collect(new Function('seen', 'return function() { seen.push(this); };'));

assert.eq(sloppy.length, 5, 'the start function and four calls of a sloppy function');
assert.ok(sloppy.every(value => value === globalThis), 'a sloppy function gets globalThis');
