// A calls a function of B through a table, that calls JS, and JS calls A: the function of A
// then uses the memory and the globals of A, and B its own once JS has returned. Emscripten's
// dynamic linking does this: a side module calls the main one through invoke_* (NJS-89).

import assert from 'neko:assert';

const { Instance, RuntimeError, Table } = WebAssembly;

// A has more globals than B: with B's it would read out of bounds.
// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 1 funcref))
//         (memory 1)
//         (data (i32.const 0) "\01")
//         (global i32 (i32.const 0))
//         (global i32 (i32.const 0))
//         (global $g i32 (i32.const 10))
//         (func $own (export "own") (type $number)
//             (i32.add (global.get $g) (i32.load8_u (i32.const 0))))
//         (func (export "call") (type $number)
//             (i32.add (call_indirect $t (type $number) (i32.const 0)) (call $own)))
//         (func (export "trap") (type $number) (unreachable)))
const moduleA = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 4, 3, 0, 0, 0,
    5, 3, 1, 0, 1,
    6, 16, 3, 127, 0, 65, 0, 11, 127, 0, 65, 0, 11, 127, 0, 65, 10, 11,
    7, 21, 3, 3, 111, 119, 110, 0, 0, 4, 99, 97, 108, 108, 0, 1, 4, 116, 114, 97, 112, 0, 2,
    10, 27, 3, 10, 0, 35, 2, 65, 0, 45, 0, 0, 106, 11, 10, 0, 65, 0, 17, 0, 0, 16, 0, 106, 11, 3, 0, 0,
    11,
    11, 7, 1, 0, 65, 0, 11, 1, 1,
]));
// (module (type $number (func (result i32)))
//         (import "env" "f" (func $f (type $number)))
//         (memory 1)
//         (data (i32.const 0) "\64")
//         (func (export "callJS") (type $number)
//             (i32.add (call $f) (i32.load8_u (i32.const 0))))
//         (func (export "callJSTwice") (type $number)
//             (i32.add (call $f) (call $f))))
const moduleB = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 9, 1, 3, 101, 110, 118, 1, 102, 0, 0,
    3, 3, 2, 0, 0,
    5, 3, 1, 0, 1,
    7, 24, 2, 6, 99, 97, 108, 108, 74, 83, 0, 1, 11, 99, 97, 108, 108, 74, 83, 84, 119, 105, 99, 101, 0,
    2,
    10, 20, 2, 10, 0, 16, 0, 65, 0, 45, 0, 0, 106, 11, 7, 0, 16, 0, 16, 0, 106, 11,
    11, 7, 1, 0, 65, 0, 11, 1, 100,
]));

const t = new Table({ element: 'anyfunc', initial: 1 });
const a = new Instance(moduleA, { env: { t } }).exports;
let f;
const b = new Instance(moduleB, { env: { f: () => f() } }).exports;

t.set(0, b.callJS);

f = () => a.own();
assert.eq(a.call(), 122, 'JS calls A');

t.set(0, b.callJSTwice);
assert.eq(a.call(), 33, 'B calls JS again after that');
t.set(0, b.callJS);

{
    let depth = 0;

    f = () => (++depth < 5 ? a.call() : a.own());
    assert.eq(a.call(), 5 * 111 + 11, 'JS calls A, which calls B again, five times');
}

{
    const errors = [];

    f = () => {
        try {
            return a.trap();
        } catch (e) {
            errors.push(e instanceof RuntimeError);

            return a.own();
        }
    };
    assert.eq(a.call(), 122, 'A traps, JS catches that and calls A again');
    assert.eq(errors, [ true ]);
}

f = () => a.trap();
assert.throws(() => a.call(), RuntimeError, 'A traps, and JS does not catch that');

f = () => {
    throw new SyntaxError('from JS');
};
assert.throws(() => a.call(), SyntaxError, 'JS throws');

{
    let depth = 0;

    f = () => {
        if (++depth === 3) {
            throw new SyntaxError('from JS');
        }

        try {
            return a.call();
        } catch (e) {
            throw new RangeError('another one', { cause: e });
        }
    };

    try {
        a.call();
        assert.fail('unreachable');
    } catch (e) {
        assert.ok(e instanceof RangeError && e.cause instanceof RangeError && e.cause.cause instanceof SyntaxError,
            'JS catches the exception of an inner call and throws another one');
    }
}

f = () => 0;
assert.eq([ a.call(), a.own(), b.callJS() ], [ 111, 11, 100 ], 'both still work');

// The modules of C compilers have a stack in their memory, whose bounds WAMR finds by these
// names and checks when a function moves the stack pointer.
// (module (type $number (func (result i32)))
//         (import "env" "t" (table $t 1 funcref))
//         (memory 1)
//         (global $sp (mut i32) (i32.const 2048))
//         (global (export "__data_end") i32 (i32.const 1024))
//         (global (export "__heap_base") i32 (i32.const 2048))
//         (func (export "own") (type $number)
//             (global.set $sp (i32.add (global.get $sp) (i32.const -16)))
//             (global.set $sp (i32.add (global.get $sp) (i32.const 16)))
//             (global.get $sp))
//         (func (export "call") (type $number)
//             (global.set $sp (i32.add (global.get $sp) (i32.const -16)))
//             (drop (call_indirect $t (type $number) (i32.const 0)))
//             (global.set $sp (i32.add (global.get $sp) (i32.const 16)))
//             (global.get $sp)))
const main = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 1,
    3, 3, 2, 0, 0,
    5, 3, 1, 0, 1,
    6, 19, 3, 127, 1, 65, 128, 16, 11, 127, 0, 65, 128, 8, 11, 127, 0, 65, 128, 16, 11,
    7, 41, 4, 10, 95, 95, 100, 97, 116, 97, 95, 101, 110, 100, 3, 1, 11, 95, 95, 104, 101, 97, 112, 95,
    98, 97, 115, 101, 3, 2, 3, 111, 119, 110, 0, 0, 4, 99, 97, 108, 108, 0, 1,
    10, 45, 2, 18, 0, 35, 0, 65, 112, 106, 36, 0, 35, 0, 65, 16, 106, 36, 0, 35, 0, 11, 24, 0, 35, 0,
    65, 112, 106, 36, 0, 65, 0, 17, 0, 0, 26, 35, 0, 65, 16, 106, 36, 0, 35, 0, 11,
]));
// (module (type $number (func (result i32)))
//         (import "env" "f" (func $f (type $number)))
//         (memory 1)
//         (global $sp (mut i32) (i32.const 65536))
//         (global (export "__data_end") i32 (i32.const 60000))
//         (global (export "__heap_base") i32 (i32.const 65536))
//         (func (export "callJS") (type $number)
//             (global.set $sp (i32.add (global.get $sp) (i32.const -16)))
//             (drop (call $f))
//             (global.set $sp (i32.add (global.get $sp) (i32.const 16)))
//             (global.get $sp)))
const side = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 9, 1, 3, 101, 110, 118, 1, 102, 0, 0,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    6, 22, 3, 127, 1, 65, 128, 128, 4, 11, 127, 0, 65, 224, 212, 3, 11, 127, 0, 65, 128, 128, 4, 11,
    7, 37, 3, 10, 95, 95, 100, 97, 116, 97, 95, 101, 110, 100, 3, 1, 11, 95, 95, 104, 101, 97, 112, 95,
    98, 97, 115, 101, 3, 2, 6, 99, 97, 108, 108, 74, 83, 0, 1,
    10, 23, 1, 21, 0, 35, 0, 65, 112, 106, 36, 0, 16, 0, 26, 35, 0, 65, 16, 106, 36, 0, 35, 0, 11,
]));

{
    const results = [];
    const { own, call } = new Instance(main, { env: { t } }).exports;
    const { callJS } = new Instance(side, { env: { f: () => results.push(own()) } }).exports;

    t.set(0, callJS);
    assert.eq([ call(), callJS(), call(), own() ], [ 2048, 65536, 2048, 2048 ], 'each has its own stack');
    assert.eq(results, [ 2032, 2048, 2032 ], 'also in the middle of a call');
}
