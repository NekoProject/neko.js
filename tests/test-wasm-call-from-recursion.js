// JS can call a function of a module from anywhere in its own stack. The static Linux builds
// took the part of the main thread's stack that was mapped at the first call for all of it, so
// this failed from a recursion of about 90 calls (NJS-89).

import assert from 'neko:assert';

// (module (func (export "f") (result i32) (i32.const 7)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    3, 2, 1, 0,
    7, 5, 1, 1, 102, 0, 0,
    10, 6, 1, 4, 0, 65, 7, 11,
]));

const { f } = new WebAssembly.Instance(module).exports;

assert.eq(f(), 7);

const down = n => (n > 0 ? down(n - 1) + 0 : f());

for (const depth of [ 10, 100, 500 ]) {
    assert.eq(down(depth), 7, `${depth} calls deep`);
}
