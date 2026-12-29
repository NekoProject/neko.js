// A Global of type externref starts with undefined if it isn't given a value, as in Node.js. It
// used to start with null (NJS-426).

import assert from 'neko:assert';

const { Global, Instance } = WebAssembly;
const value = 'externref';

// (module (import "env" "g" (global $g externref))
//         (func (export "get") (result externref) (global.get $g)))
const reader = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 111,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 111, 0,
    3, 2, 1, 0,
    7, 7, 1, 3, 103, 101, 116, 0, 0,
    10, 6, 1, 4, 0, 35, 0, 11,
]));
// (module (import "env" "g" (global $g (mut externref)))
//         (func (export "get") (result externref) (global.get $g)))
const mutableReader = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 111,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 111, 1,
    3, 2, 1, 0,
    7, 7, 1, 3, 103, 101, 116, 0, 0,
    10, 6, 1, 4, 0, 35, 0, 11,
]));
for (const [ mutable, module ] of [ [ false, reader ], [ true, mutableReader ] ]) {
    const check = (g, expected, message) => {
        assert.is(g.value, expected, message);
        assert.is(new Instance(module, { env: { g } }).exports.get(), expected, `${message}, in a module`);
        assert.is(g.value, expected, `${message}, after the import`);
    };

    check(new Global({ value, mutable }), undefined, 'without a value');
    check(new Global({ value, mutable }, undefined), undefined, 'undefined');
    check(new Global({ value, mutable }, null), null, 'null');
}

// That of a funcref is still null.
assert.is(new Global({ value: 'funcref' }).value, null);
