// The start function of a module can be one that it imports. Instantiation calls it, and throws
// what it throws (NJS-433).

import assert from 'neko:assert';

// (module
//   (import "env" "other" (func $other))
//   (import "env" "start" (func $start))
//   (import "env" "memory" (memory 1))
//   (data (i32.const 0) "\2a")
//   (start $start))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 39, 3,
    3, 101, 110, 118, 5, 111, 116, 104, 101, 114, 0, 0,
    3, 101, 110, 118, 5, 115, 116, 97, 114, 116, 0, 0,
    3, 101, 110, 118, 6, 109, 101, 109, 111, 114, 121, 2, 0, 1,
    8, 1, 1,
    11, 7, 1, 0, 65, 0, 11, 1, 42,
]));

// (module
//   (global $count (export "count") (mut i32) (i32.const 0))
//   (func (export "start") (global.set $count (i32.add (global.get $count) (i32.const 1)))))
const exporter = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    3, 2, 1, 0,
    6, 6, 1, 127, 1, 65, 0, 11,
    7, 17, 2, 5, 99, 111, 117, 110, 116, 3, 0, 5, 115, 116, 97, 114, 116, 0, 0,
    10, 11, 1, 9, 0, 35, 0, 65, 1, 106, 36, 0, 11,
]));

const newImports = start => ({
    env: {
        other: () => assert.fail('only the start function is called'),
        start,
        memory: new WebAssembly.Memory({ initial: 1 }),
    },
});

// It is called once, without arguments, when the memory is ready.
const calls = [];
const imports = newImports((...args) => calls.push([ args.length, new Uint8Array(imports.env.memory.buffer)[0] ]));

new WebAssembly.Instance(module, imports);
assert.eq(calls, [ [ 0, 42 ] ], 'new WebAssembly.Instance()');

calls.length = 0;
await WebAssembly.instantiate(module, imports);
assert.eq(calls, [ [ 0, 42 ] ], 'WebAssembly.instantiate()');

// Each instance calls the function that it got, also one that is created in the meantime.
const order = [];

new WebAssembly.Instance(module, newImports(() => {
    order.push('outer');
    new WebAssembly.Instance(module, newImports(() => order.push('inner')));
    order.push('outer again');
}));
assert.eq(order, [ 'outer', 'inner', 'outer again' ], 'instances of one module');

// A function of another instance.
const { exports } = new WebAssembly.Instance(exporter);

new WebAssembly.Instance(module, newImports(exports.start));
assert.eq(exports.count.value, 1, 'a function that another instance exports');

// Errors.
const error = new RangeError('from start');
const failing = newImports(() => {
    throw error;
});
let thrown;

try {
    new WebAssembly.Instance(module, failing);
} catch (e) {
    thrown = e;
}

assert.is(thrown, error, 'new WebAssembly.Instance() throws the error');
thrown = undefined;

try {
    await WebAssembly.instantiate(module, failing);
} catch (e) {
    thrown = e;
}

assert.is(thrown, error, 'WebAssembly.instantiate() rejects with the error');
