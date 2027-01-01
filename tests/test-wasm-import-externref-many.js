// What an imported JS function returns as an externref is freed during the call, once the running
// WebAssembly code can't have it any more. Otherwise a module that runs for a long time would
// need more and more memory (NJS-501).

import assert from 'neko:assert';

// (module (import "env" "give" (func $give (result externref)))
//         (import "env" "js" (func $js))
//         (global $g (export "global") (mut externref) (ref.null extern))
//         (table (export "table") 1 externref)
//         (func (export "run") (param $count i32) (result externref) (local $first externref)
//             (local.set $first (call $give))
//             (global.set $g (call $give))
//             (table.set (i32.const 0) (call $give))
//             (loop $next
//                 (drop (call $give))
//                 (local.set $count (i32.sub (local.get $count) (i32.const 1)))
//                 (br_if $next (local.get $count)))
//             (call $js)
//             (local.get $first)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 13, 3, 96, 0, 1, 111, 96, 0, 0, 96, 1, 127, 1, 111,
    2, 21, 2, 3, 101, 110, 118, 4, 103, 105, 118, 101, 0, 0, 3, 101, 110, 118, 2, 106, 115, 0, 1,
    3, 2, 1, 2,
    4, 4, 1, 111, 0, 1,
    6, 6, 1, 111, 1, 208, 111, 11,
    7, 24, 3, 6, 103, 108, 111, 98, 97, 108, 3, 0, 5, 116, 97, 98, 108, 101, 1, 0, 3, 114, 117, 110, 0,
    2,
    10, 41, 1, 39, 1, 1, 111, 16, 0, 33, 1, 16, 0, 36, 0, 65, 0, 16, 0, 38, 0, 3, 64, 16, 0, 26, 32, 0,
    65, 1, 107, 33, 0, 32, 0, 13, 0, 11, 16, 1, 32, 1, 11,
]));
// References are numbers, and the stack is searched for them. The values in this table take the
// low ones, which constants such as 1 would keep alive by accident. A Table that no instance has
// would keep them in JS.
// (module (table (export "others") 100 externref))
const owner = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    4, 4, 1, 111, 0, 100,
    7, 10, 1, 6, 111, 116, 104, 101, 114, 115, 1, 0,
]));
const { others } = new WebAssembly.Instance(owner).exports;

for (let i = 0; i < others.length; i++) {
    others.set(i, { other: i });
}

const refs = [];

function give() {
    const value = { n: refs.length };

    refs.push(new WeakRef(value));

    return value;
}

const count = 5000;
let alive;
let innerFirst;

const inner = new WebAssembly.Instance(module, { env: {
    give,
    js() {
        alive = refs.filter(ref => ref.deref() !== undefined).length;
    },
} }).exports;

// The stack of this one has a value, too, while it waits for the other one.
const outer = new WebAssembly.Instance(module, { env: {
    give,
    js() {
        innerFirst = inner.run(count);
    },
} }).exports;

const outerFirst = outer.run(1);

assert.eq(refs.length, count + 7);
assert.ok(alive < 1000, `${alive} of ${refs.length} values were alive`);

assert.eq([ outerFirst.n, outer.global.value.n, outer.table.get(0).n ], [ 0, 1, 2 ]);
assert.eq([ innerFirst.n, inner.global.value.n, inner.table.get(0).n ], [ 4, 5, 6 ]);

for (let i = 0; i < others.length; i++) {
    assert.eq(others.get(i).other, i);
}
