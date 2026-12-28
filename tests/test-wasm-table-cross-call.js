// A function that a module calls through a table runs in the instance that it belongs to, and
// what goes wrong there reaches the caller and leaves both instances usable (NJS-89).

import assert from 'neko:assert';

const { Instance, RuntimeError, Table } = WebAssembly;

// The types are in another order than in `callee`: they have to be compared by what they are.
// (module (type $number (func (result i32)))
//         (type $sum (func (param i32 i32) (result i32)))
//         (import "env" "t" (table $t 1 funcref))
//         (memory 1)
//         (global $g (mut i32) (i32.const 1))
//         (data (i32.const 0) "\01")
//         (func $own (export "own") (type $number)
//             (i32.add (global.get $g) (i32.load8_u (i32.const 0))))
//         (func (export "call") (param i32) (result i32)
//             (i32.add (call_indirect $t (type $number) (local.get 0)) (call $own)))
//         (func (export "callSum") (param i32) (result i32)
//             (call_indirect $t (type $sum) (i32.const 30) (i32.const 12) (local.get 0))))
const caller = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 16, 3, 96, 0, 1, 127, 96, 2, 127, 127, 1, 127, 96, 1, 127, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 4, 3, 0, 2, 2,
    5, 3, 1, 0, 1,
    6, 6, 1, 127, 1, 65, 1, 11,
    7, 24, 3, 3, 111, 119, 110, 0, 0, 4, 99, 97, 108, 108, 0, 1, 7, 99, 97, 108, 108, 83, 117, 109, 0,
    2,
    10, 35, 3, 10, 0, 35, 0, 65, 0, 45, 0, 0, 106, 11, 10, 0, 32, 0, 17, 0, 0, 16, 0, 106, 11, 11, 0,
    65, 30, 65, 12, 32, 0, 17, 1, 0, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 1,
]));
// (module (type $nothing (func))
//         (type $sum (func (param i32 i32) (result i32)))
//         (type $number (func (result i32)))
//         (import "env" "f" (func $f (type $number)))
//         (global $unused (mut i32) (i32.const 0))
//         (global $g (mut i32) (i32.const 100))
//         (memory 1)
//         (data (i32.const 0) "\64")
//         (func (export "sum") (type $sum) (i32.add (local.get 0) (local.get 1)))
//         (func (export "count") (type $number)
//             (global.set $g (i32.add (global.get $g) (i32.const 1)))
//             (i32.add (global.get $g) (i32.load8_u (i32.const 0))))
//         (func (export "trap") (type $number) (unreachable))
//         (func (export "callJS") (type $number) (call $f))
//         (func (export "nothing") (type $nothing))
//         (export "f" (func $f)))
const callee = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 14, 3, 96, 0, 0, 96, 2, 127, 127, 1, 127, 96, 0, 1, 127,
    2, 9, 1, 3, 101, 110, 118, 1, 102, 0, 2,
    3, 6, 5, 1, 2, 2, 2, 0,
    5, 3, 1, 0, 1,
    6, 12, 2, 127, 1, 65, 0, 11, 127, 1, 65, 228, 0, 11,
    7, 45, 6, 3, 115, 117, 109, 0, 1, 5, 99, 111, 117, 110, 116, 0, 2, 4, 116, 114, 97, 112, 0, 3, 6,
    99, 97, 108, 108, 74, 83, 0, 4, 7, 110, 111, 116, 104, 105, 110, 103, 0, 5, 1, 102, 0, 0,
    10, 39, 5, 7, 0, 32, 0, 32, 1, 106, 11, 17, 0, 35, 1, 65, 1, 106, 36, 1, 35, 1, 65, 0, 45, 0, 0,
    106, 11, 3, 0, 0, 11, 4, 0, 16, 0, 11, 2, 0, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 100,
]));

const t = new Table({ element: 'anyfunc', initial: 1 });
const { call, callSum, own } = new Instance(caller, { env: { t } }).exports;
let f;
const { sum, count, trap, callJS, nothing, f: imported } = new Instance(callee, { env: { f: () => f() } }).exports;

t.set(0, sum);
assert.eq(callSum(0), 42, 'the arguments and the result');

t.set(0, count);
assert.eq(call(0), 203, 'the callee uses its own memory and globals, and then the caller does');
assert.eq(call(0), 204, 'the callee keeps what it changed');
assert.eq(count(), 203, 'also when JS calls it');

function works(message) {
    t.set(0, sum);
    assert.eq(callSum(0), 42, `${message}: the caller still works, and calls the callee`);
    assert.eq(own(), 2, message);
    assert.eq(sum(1, 2), 3, `${message}: the callee still works`);
}

t.set(0, trap);
assert.throws(() => call(0), RuntimeError, 'the callee traps');
works('after a trap');

for (const [ name, func ] of [ [ 'calls JS', callJS ], [ 'is imported from JS', imported ] ]) {
    t.set(0, func);
    f = () => 40;
    assert.eq(call(0), 42, `a function that ${name}`);

    const error = new SyntaxError('from JS');

    f = () => {
        throw error;
    };

    try {
        call(0);
        assert.fail('unreachable');
    } catch (e) {
        assert.is(e, error, `the exception of a function that ${name}`);
    }

    works(`after the exception of a function that ${name}`);
}

for (const func of [ sum, nothing ]) {
    t.set(0, func);
    assert.throws(() => call(0), RuntimeError, 'a function of another type');
}

works('after a function of another type');

t.set(0, null);
assert.throws(() => call(0), RuntimeError, 'null');
assert.throws(() => call(1), RuntimeError, 'an index that is out of bounds');
works('after an element that is no function');

// Any number of instances, one after the other
// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 1 funcref))
//         (import "env" "id" (global $id i32))
//         (memory 1)
//         (func (export "run") (type $number)
//             (i32.store8 (i32.const 0) (i32.const 1))
//             (i32.add
//                 (call_indirect $t (type $number) (global.get $id))
//                 (i32.load8_u (i32.const 0)))))
const next = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 21, 2, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1, 3, 101, 110, 118, 2, 105, 100, 3, 127, 0,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    7, 7, 1, 3, 114, 117, 110, 0, 0,
    10, 22, 1, 20, 0, 65, 0, 65, 1, 58, 0, 0, 35, 0, 17, 0, 0, 65, 0, 45, 0, 0, 106, 11,
]));

{
    const chain = new Table({ element: 'anyfunc', initial: 0 }, null);

    chain.grow(1, new Instance(callee, { env: { f: () => 0 } }).exports.count);

    for (let id = 0; id < 20; id++) {
        chain.grow(1, new Instance(next, { env: { t: chain, id } }).exports.run);
    }

    assert.eq(chain.get(20)(), 221);
}

// The callee can grow the table that it is called through, and replace itself in it.
// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 1 funcref))
//         (func $new (type $number) (i32.const 5))
//         (func (export "run") (type $number)
//             (drop (table.grow $t (ref.null func) (i32.const 10000)))
//             (table.set $t (i32.const 0) (ref.func $new))
//             (table.size $t))
//         (elem declare func $new))
const grower = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 3, 2, 0, 0,
    7, 7, 1, 3, 114, 117, 110, 0, 1,
    9, 5, 1, 3, 0, 1, 0,
    10, 28, 2, 4, 0, 65, 5, 11, 21, 0, 208, 112, 65, 144, 206, 0, 252, 15, 0, 26, 65, 0, 210, 0, 38, 0,
    252, 16, 0, 11,
]));

{
    const { run } = new Instance(grower, { env: { t } }).exports;

    t.set(0, run);
    assert.eq(call(0), 10_003);
    assert.eq(call(0), 7);
}

// Each of these calls needs some of the native stack. ASan turns off WAMR's check of that.
// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 2 funcref))
//         (import "env" "other" (global $other i32))
//         (func (export "callOther") (type $number)
//             (call_indirect $t (type $number) (global.get $other))))
const mutual = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 24, 2, 3, 101, 110, 118, 1, 116, 1, 112, 0, 2, 3, 101, 110, 118, 5, 111, 116, 104, 101, 114, 3,
    127, 0,
    3, 2, 1, 0,
    7, 13, 1, 9, 99, 97, 108, 108, 79, 116, 104, 101, 114, 0, 0,
    10, 9, 1, 7, 0, 35, 0, 17, 0, 0, 11,
]));

if (!neko.env.ASAN_OPTIONS) {
    const pair = new Table({ element: 'anyfunc', initial: 2 });
    const first = new Instance(mutual, { env: { t: pair, other: 1 } }).exports.callOther;
    const second = new Instance(mutual, { env: { t: pair, other: 0 } }).exports.callOther;

    pair.set(0, first);
    pair.set(1, second);

    for (let i = 0; i < 3; i++) {
        // A RuntimeError here, a RangeError in Node.js
        assert.throws(() => first(), undefined, 'two instances that call each other endlessly');
    }

    pair.set(1, sum);
    assert.throws(() => first(), RuntimeError);
    pair.set(1, count);
    assert.eq(typeof first(), 'number', 'both can still be used');
}
