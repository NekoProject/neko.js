// An imported JS function can take and return an externref, which is any JS value (NJS-501).

import assert from 'neko:assert';

// (module (import "env" "take" (func $take (param externref)))
//         (import "env" "give" (func $give (result externref)))
//         (global $g (export "global") (mut externref) (ref.null extern))
//         (table (export "table") 1 externref)
//         (func (export "take") (param externref) (call $take (local.get 0)))
//         (func (export "takeNull") (call $take (ref.null extern)))
//         (func (export "takeUnset") (local externref) (call $take (local.get 0)))
//         (func (export "takeStored")
//             (call $take (global.get $g))
//             (call $take (table.get (i32.const 0))))
//         (func (export "give") (result externref) (call $give))
//         (func (export "isNull") (result i32) (ref.is_null (call $give)))
//         (func (export "store")
//             (global.set $g (call $give))
//             (table.set (i32.const 0) (call $give))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 16, 4, 96, 1, 111, 0, 96, 0, 1, 111, 96, 0, 0, 96, 0, 1, 127,
    2, 23, 2, 3, 101, 110, 118, 4, 116, 97, 107, 101, 0, 0, 3, 101, 110, 118, 4, 103, 105, 118, 101, 0,
    1,
    3, 8, 7, 0, 2, 2, 2, 1, 3, 2,
    4, 4, 1, 111, 0, 1,
    6, 6, 1, 111, 1, 208, 111, 11,
    7, 85, 9, 6, 103, 108, 111, 98, 97, 108, 3, 0, 5, 116, 97, 98, 108, 101, 1, 0, 4, 116, 97, 107, 101,
    0, 2, 8, 116, 97, 107, 101, 78, 117, 108, 108, 0, 3, 9, 116, 97, 107, 101, 85, 110, 115, 101, 116,
    0, 4, 10, 116, 97, 107, 101, 83, 116, 111, 114, 101, 100, 0, 5, 4, 103, 105, 118, 101, 0, 6, 6, 105,
    115, 78, 117, 108, 108, 0, 7, 5, 115, 116, 111, 114, 101, 0, 8,
    10, 61, 7, 6, 0, 32, 0, 16, 0, 11, 6, 0, 208, 111, 16, 0, 11, 8, 1, 1, 111, 32, 0, 16, 0, 11, 12, 0,
    35, 0, 16, 0, 65, 0, 37, 0, 16, 0, 11, 4, 0, 16, 1, 11, 5, 0, 16, 1, 209, 11, 12, 0, 16, 1, 36, 0,
    65, 0, 16, 1, 38, 0, 11,
]));
let taken = [];
let given;
const { exports } = new WebAssembly.Instance(module, { env: {
    take(...args) {
        taken.push(args);
    },
    give: () => given,
} });

function assertTaken(expected, message) {
    assert.eq(taken.length, expected.length, `${message}: number of calls`);

    for (const [ i, args ] of taken.entries()) {
        assert.eq(args.length, 1, `${message}: number of arguments`);
        assert.is(args[0], expected[i], message);
    }

    taken = [];
}

const values = [
    {}, [], () => {}, class {}, Symbol('s'), 'text', '', 1, 0, -0, 1.5, NaN, 2n ** 70n, true, false, undefined, null,
    exports.give, new WebAssembly.RuntimeError('not thrown'),
];

for (const value of values) {
    const message = typeof value === 'function' ? 'a function' : String(value);

    exports.take(value);
    assertTaken([ value ], `${message} as an argument`);

    given = value;
    assert.is(exports.give(), value, `${message} as a result`);
    assert.eq(exports.isNull(), value === null ? 1 : 0, `${message}: ref.is_null`);

    exports.store();
    given = 'another value';
    assert.is(exports.global.value, value, `${message} in a global`);
    assert.is(exports.table.get(0), value, `${message} in a table`);
    exports.takeStored();
    assertTaken([ value, value ], `${message} from a global and a table`);
}

exports.takeNull();
exports.takeUnset();
assertTaken([ null, null ], 'ref.null and a local that is not set');

// What the function throws reaches the caller, whether it takes or returns an externref.
const error = { reason: 'thrown' };
const fail = () => {
    throw error;
};
const failing = new WebAssembly.Instance(module, { env: { take: fail, give: fail } }).exports;

for (const name of [ 'take', 'give', 'store' ]) {
    let caught;

    try {
        failing[name]({});
    } catch (e) {
        caught = e;
    }

    assert.is(caught, error, `${name}() throws the same value`);
}

// Without a return value, the module gets undefined, which is not null.
const nothing = new WebAssembly.Instance(module, { env: { take() {}, give() {} } }).exports;

assert.is(nothing.give(), undefined);
assert.eq(nothing.isNull(), 0);
