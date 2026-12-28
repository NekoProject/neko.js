// A mutable global that one module exports can be imported by others, which then
// all use the storage of the module that defines it.

import assert from 'neko:assert';

// (module (global $g (export "g") (mut i32) (i32.const 1))
//         (func (export "get") (result i32) global.get $g)
//         (func (export "set") (param i32) local.get 0 global.set $g))
const definer = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 1, 127, 0,
    3, 3, 2, 0, 1,
    6, 6, 1, 127, 1, 65, 1, 11,
    7, 17, 3, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1, 1, 103, 3, 0,
    10, 13, 2, 4, 0, 35, 0, 11, 6, 0, 32, 0, 36, 0, 11,
]);

// (module (import "env" "g" (global $g (mut i32)))
//         (export "g" (global $g))
//         (func (export "get") (result i32) global.get $g)
//         (func (export "set") (param i32) local.get 0 global.set $g))
const importer = new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, 127, 96, 1, 127, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, 127, 1,
    3, 3, 2, 0, 1,
    7, 17, 3, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1, 1, 103, 3, 0,
    10, 13, 2, 4, 0, 35, 0, 11, 6, 0, 32, 0, 36, 0, 11,
]);

const link = (bytes, env) => new WebAssembly.Instance(new WebAssembly.Module(bytes), { env }).exports;

const a = link(definer, {});
const b = link(importer, { g: a.g });
const c = link(importer, { g: b.g });

assert.eq(b.get(), 1, 'the second module starts with the value of the first');
assert.eq(c.get(), 1, 'and so does the third');

const all = {
    'the first module': [ a.get, a.set ],
    'the second module': [ b.get, b.set ],
    'the third module': [ c.get, c.set ],
    'JS': [ () => a.g.value, value => {
        a.g.value = value;
    } ],
};
let next = 10;

for (const [ writer, [ , write ] ] of Object.entries(all)) {
    const value = next++;

    write(value);

    for (const [ reader, [ read ] ] of Object.entries(all)) {
        assert.eq(read(), value, `${reader} reads what ${writer} wrote`);
    }
}
