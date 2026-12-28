// A mutable Global that a module imports twice is one global.

import assert from 'neko:assert';

// (module (import "env" "g" (global $first (mut i32)))
//         (import "env" NAME (global $second (mut i32)))
//         (func (export "getSecond") (result i32) global.get $second)
//         (func (export "setFirst") (param i32) local.get 0 global.set $first))
const moduleFor = name => new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 1, 127, 0,
    2, 19, 2, 3, 101, 110, 118, 1, 103, 3, 127, 1, 3, 101, 110, 118, 1, name.charCodeAt(0), 3, 127, 1,
    3, 3, 2, 0, 1,
    7, 24, 2, 9, 103, 101, 116, 83, 101, 99, 111, 110, 100, 0, 0, 8, 115, 101, 116, 70, 105, 114, 115, 116, 0, 1,
    10, 13, 2, 4, 0, 35, 1, 11, 6, 0, 32, 0, 36, 0, 11,
]));

for (const [ what, name ] of [ [ 'two names', 'h' ], [ 'one name, declared twice', 'g' ] ]) {
    const g = new WebAssembly.Global({ value: 'i32', mutable: true }, 1);
    const { getSecond, setFirst } = new WebAssembly.Instance(moduleFor(name), { env: { g, [name]: g } }).exports;

    assert.eq(getSecond(), 1, `${what}: the second import has the value`);
    setFirst(3);
    assert.eq(getSecond(), 3, `${what}: the second import sees a write to the first`);
    assert.eq(g.value, 3, `${what}: JS sees it too`);
}
