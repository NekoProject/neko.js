// See test-wasm-memory-address-space-garbage.js.

// (module (memory (export "memory") 1)
//         (func (export "grow") (param i32) (result i32) (memory.grow (local.get 0))))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 6, 1, 96, 1, 127, 1, 127,
    3, 2, 1, 0,
    5, 3, 1, 0, 1,
    7, 17, 2, 6, 109, 101, 109, 111, 114, 121, 2, 0, 4, 103, 114, 111, 119, 0, 0,
    10, 8, 1, 6, 0, 32, 0, 64, 0, 11,
]));

let grown = 0;

for (let i = 0; i < 100; i++) {
    if (new WebAssembly.Instance(module).exports.grow(100) === 1) {
        grown++;
    }
}

// Only the GC frees these: each one refers to itself.
const createFull = () => {
    const memory = new WebAssembly.Memory({ initial: 8000, maximum: 8000 });

    memory.self = memory;
};
let full = 0;

for (let i = 0; i < 20; i++) {
    createFull();
    full++;
}

console.log(grown, full);
