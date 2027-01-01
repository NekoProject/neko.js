// Prints how many levels deep JS and a module can call each other.

// (module (import "env" "f" (func $f)) (func (export "g") (call $f)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 4, 1, 96, 0, 0,
    2, 9, 1, 3, 101, 110, 118, 1, 102, 0, 0,
    3, 2, 1, 0,
    7, 5, 1, 1, 103, 0, 1,
    10, 6, 1, 4, 0, 16, 0, 11,
]));

let levels = 0;
const { g } = new WebAssembly.Instance(module, {
    env: {
        f() {
            levels++;
            g();
        },
    },
}).exports;

try {
    g();
} catch (e) {
    if (!(e instanceof RangeError)) {
        throw e;
    }
}

console.log(levels);
