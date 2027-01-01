// An imported JS function can take and return a funcref: null or a WebAssembly function (NJS-501).

import assert from 'neko:assert';

// (module (type $number (func (result i32)))
//         (import "env" "take" (func $take (param funcref)))
//         (import "env" "give" (func $give (result funcref)))
//         (table (export "table") 1 funcref)
//         (func $exported (export "exported") (result i32) (i32.const 1))
//         (func $hidden (result i32) (i32.const 2))
//         (elem declare func $exported $hidden $take)
//         (func (export "take") (param funcref) (call $take (local.get 0)))
//         (func (export "takeNull") (call $take (ref.null func)))
//         (func (export "takeUnset") (local funcref) (call $take (local.get 0)))
//         (func (export "takeExported") (call $take (ref.func $exported)))
//         (func (export "takeHidden") (call $take (ref.func $hidden)))
//         (func (export "takeImported") (call $take (ref.func $take)))
//         (func (export "getHidden") (result funcref) (ref.func $hidden))
//         (func (export "give") (result funcref) (call $give))
//         (func (export "isNull") (result i32) (ref.is_null (call $give)))
//         (func (export "callGiven") (result i32)
//             (table.set (i32.const 0) (call $give))
//             (call_indirect (type $number) (i32.const 0))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 16, 4, 96, 0, 1, 127, 96, 1, 112, 0, 96, 0, 1, 112, 96, 0, 0,
    2, 23, 2, 3, 101, 110, 118, 4, 116, 97, 107, 101, 0, 1, 3, 101, 110, 118, 4, 103, 105, 118, 101, 0,
    2,
    3, 13, 12, 0, 0, 1, 3, 3, 3, 3, 3, 2, 2, 0, 0,
    4, 4, 1, 112, 0, 1,
    7, 133, 1, 12, 5, 116, 97, 98, 108, 101, 1, 0, 8, 101, 120, 112, 111, 114, 116, 101, 100, 0, 2, 4,
    116, 97, 107, 101, 0, 4, 8, 116, 97, 107, 101, 78, 117, 108, 108, 0, 5, 9, 116, 97, 107, 101, 85,
    110, 115, 101, 116, 0, 6, 12, 116, 97, 107, 101, 69, 120, 112, 111, 114, 116, 101, 100, 0, 7, 10,
    116, 97, 107, 101, 72, 105, 100, 100, 101, 110, 0, 8, 12, 116, 97, 107, 101, 73, 109, 112, 111, 114,
    116, 101, 100, 0, 9, 9, 103, 101, 116, 72, 105, 100, 100, 101, 110, 0, 10, 4, 103, 105, 118, 101, 0,
    11, 6, 105, 115, 78, 117, 108, 108, 0, 12, 9, 99, 97, 108, 108, 71, 105, 118, 101, 110, 0, 13,
    9, 7, 1, 3, 0, 3, 2, 3, 0,
    10, 85, 12, 4, 0, 65, 1, 11, 4, 0, 65, 2, 11, 6, 0, 32, 0, 16, 0, 11, 6, 0, 208, 112, 16, 0, 11, 8,
    1, 1, 112, 32, 0, 16, 0, 11, 6, 0, 210, 2, 16, 0, 11, 6, 0, 210, 3, 16, 0, 11, 6, 0, 210, 0, 16, 0,
    11, 4, 0, 210, 3, 11, 4, 0, 16, 1, 11, 5, 0, 16, 1, 209, 11, 13, 0, 65, 0, 16, 1, 38, 0, 65, 0, 17,
    0, 0, 11,
]));
// (module (func (export "f") (result i32) (i32.const 3)))
const other = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 2, 1, 0,
    7, 5, 1, 1, 102, 0, 0,
    10, 6, 1, 4, 0, 65, 3, 11,
]));
let taken = [];
let given = null;
const env = {
    take(...args) {
        taken.push(...args);
    },
    give: () => given,
};
const { exports } = new WebAssembly.Instance(module, { env });
const { f } = new WebAssembly.Instance(other).exports;

// What the import gets when the module calls it once.
function getTaken(name, ...args) {
    taken = [];
    exports[name](...args);
    assert.eq(taken.length, 1, `${name}: number of arguments`);

    return taken[0];
}

assert.is(getTaken('takeNull'), null);
assert.is(getTaken('takeUnset'), null, 'a local that is not set');
assert.is(getTaken('take', null), null);
assert.is(getTaken('take', f), f, 'a function of another instance');
assert.is(getTaken('takeExported'), exports.exported, 'an exported function');

// JS sees this one here first. After that, it is always the same object.
const hidden = getTaken('takeHidden');

assert.eq(hidden(), 2, 'a function that is not exported');
assert.is(getTaken('takeHidden'), hidden);
assert.is(getTaken('take', hidden), hidden);
assert.is(exports.getHidden(), hidden);

// The WebAssembly function that calls the JS function, and not that one itself.
const imported = getTaken('takeImported');

assert.isNot(imported, env.take);
taken = [];
imported(f);
assert.is(taken[0], f);

assert.is(exports.give(), null);
assert.eq(exports.isNull(), 1);
assert.throws(() => exports.callGiven(), WebAssembly.RuntimeError, 'null can not be called');

for (const [ fn, result ] of [ [ exports.exported, 1 ], [ hidden, 2 ], [ f, 3 ] ]) {
    given = fn;
    assert.is(exports.give(), fn);
    assert.eq(exports.isNull(), 0);
    assert.eq(exports.callGiven(), result);
    assert.is(exports.table.get(0), fn);
}

// Anything else is a TypeError, and the module doesn't go on.
const invalid = [
    undefined, () => 1, f.bind(null), env.take, class {}, {}, { instance: null, index: 0 }, [ f ], 0, 1n, 'f', true,
    Symbol('f'), exports.table, new Proxy(f, {}),
];

exports.table.set(0, f);

for (const [ i, value ] of invalid.entries()) {
    given = value;
    assert.throws(() => exports.give(), TypeError, `result ${i}`);
    assert.throws(() => exports.callGiven(), TypeError, `result ${i} is not stored`);
    assert.is(exports.table.get(0), f, `after result ${i}`);
}

const nothing = new WebAssembly.Instance(module, { env: { take() {}, give() {} } }).exports;

assert.throws(() => nothing.give(), TypeError, 'no return value');

given = f;
assert.eq(exports.callGiven(), 3, 'the instance still works');
