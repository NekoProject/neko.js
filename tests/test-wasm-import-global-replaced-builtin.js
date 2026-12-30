// A program can replace the functions that Global converts its value with. What they return
// may be wrong for the type, which must not abort the process when a module imports it.

import assert from 'neko:assert';

function convertWith(object, name, replacement, type) {
    const original = object[name];

    object[name] = replacement;

    try {
        return new WebAssembly.Global({ value: type }, '5');
    } finally {
        object[name] = original;
    }
}

// (module (import "m" "g" (global T)))
const instantiate = (type, g) => new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 8, 1, 1, 109, 1, 103, 3, type, 0,
])), { m: { g } });

const i64 = convertWith(BigInt, 'asIntN', () => 5, 'i64');
const f32 = convertWith(Math, 'fround', () => 5n, 'f32');

assert.throws(() => instantiate(126, i64), TypeError);
assert.throws(() => instantiate(125, f32), TypeError);
