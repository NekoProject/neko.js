// See test-wasm-memory-address-space.js.

// (module (import "env" "memory" (memory 1 65536))
//         (func (export "grow") (param i32) (result i32) (memory.grow (local.get 0))))
const growing = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 6, 1, 96, 1, 127, 1, 127,
    2, 18, 1, 3, 101, 110, 118, 6, 109, 101, 109, 111, 114, 121, 2, 1, 1, 128, 128, 4,
    3, 2, 1, 0,
    7, 8, 1, 4, 103, 114, 111, 119, 0, 0,
    10, 8, 1, 6, 0, 32, 0, 64, 0, 11,
]));
// (module (import "env" "memory" (memory 1 65535)))
const smaller = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 18, 1, 3, 101, 110, 118, 6, 109, 101, 109, 111, 114, 121, 2, 1, 1, 255, 255, 3,
]));

const attempt = func => {
    try {
        return func();
    } catch (e) {
        return e.name;
    }
};

const memory = new WebAssembly.Memory({ initial: 1, maximum: 65536 });

new Uint8Array(memory.buffer)[7] = 7;

// Its addresses can come right before those of the first one.
const second = new WebAssembly.Memory({ initial: 1, maximum: 65536 });
const { grow } = new WebAssembly.Instance(growing, { env: { memory } }).exports;

console.log(JSON.stringify({
    tooMuch: [ attempt(() => memory.grow(60000)), grow(60000) ],
    tooMuchForTheSecond: attempt(() => second.grow(20000)),
    pagesAfterThat: memory.buffer.byteLength / 65536,
    little: [ attempt(() => memory.grow(100)), grow(100) ],
    pagesAtTheEnd: memory.buffer.byteLength / 65536,
    byte: new Uint8Array(memory.buffer)[7],
    importWithSmallerMaximum: attempt(() => new WebAssembly.Instance(smaller, { env: { memory } })),
}));
