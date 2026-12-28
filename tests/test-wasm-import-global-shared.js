// JS and a module that imports a mutable Global read and write the same value.

import assert from 'neko:assert';

// (module (import "env" "g" (global $g (mut T)))
//         (func (export "get") (result T) global.get $g)
//         (func (export "set") (param T) local.get 0 global.set $g))
const accessors = T => new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 1, T, 96, 1, T, 0,
    2, 10, 1, 3, 101, 110, 118, 1, 103, 3, T, 1,
    3, 3, 2, 0, 1,
    7, 13, 2, 3, 103, 101, 116, 0, 0, 3, 115, 101, 116, 0, 1,
    10, 13, 2, 4, 0, 35, 0, 11, 6, 0, 32, 0, 36, 0, 11,
]);
const types = { i32: 127, i64: 126, f32: 125, f64: 124 };

async function link(type, g) {
    return (await WebAssembly.instantiate(accessors(types[type]), { env: { g } })).instance.exports;
}

// The example of NJS-87.
{
    const g = new WebAssembly.Global({ value: 'i32', mutable: true }, 42);
    const { get, set } = await link('i32', g);

    assert.eq(get(), 42, 'the module starts with the value of the Global');
    g.value = 10;
    assert.eq(get(), 10, 'the module sees what JS wrote');
    set(32);
    assert.eq(get(), 32, 'the module sees what it wrote');
    assert.eq(g.value, 32, 'JS sees what the module wrote');
}

const values = {
    i32: [ 0, -1, 2 ** 31 - 1, -(2 ** 31) ],
    i64: [ 0n, 5n, -7n, 2n ** 40n + 1n, -(2n ** 63n) ],
    f32: [ 1.5, -0, NaN, Infinity, Math.fround(0.1) ],
    f64: [ 1.1, -0, NaN, -Infinity, 5e-324 ],
};

for (const [ type, list ] of Object.entries(values)) {
    for (const first of list) {
        const g = new WebAssembly.Global({ value: type, mutable: true }, first);

        assert.is(g.value, first, `${type}: ${first} before it is imported`);

        const { get, set } = await link(type, g);
        // The result of a function is a Number if it is a small i64.
        const read = () => type === 'i64' ? BigInt(get()) : get();

        assert.is(g.value, first, `${type}: ${first} after it is imported`);
        assert.is(read(), first, `${type}: the module starts with ${first}`);

        for (const value of list) {
            g.value = value;
            assert.is(read(), value, `${type}: the module reads ${value}`);
            assert.is(g.value, value, `${type}: JS reads back ${value}`);
        }

        for (const value of list) {
            set(value);
            assert.is(g.value, value, `${type}: JS reads ${value} of the module`);
        }
    }
}

// Values are converted in the same way before and after.
for (const [ type, value, expected ] of [
    [ 'i32', 2 ** 32 + 3.7, 3 ],
    [ 'i64', 2n ** 64n - 1n, -1n ],
    [ 'f32', 0.1, Math.fround(0.1) ],
    [ 'f64', { valueOf: () => 2.5 }, 2.5 ],
]) {
    const g = new WebAssembly.Global({ value: type, mutable: true });

    g.value = value;
    assert.is(g.value, expected, `${type}: converted before it is imported`);

    await link(type, g);
    g.value = type === 'i64' ? 0n : 0;
    g.value = value;
    assert.is(g.value, expected, `${type}: converted after it is imported`);
}

// The conversion of a value can run code that imports the Global.
{
    const module = new WebAssembly.Module(accessors(types.i32));
    const g = new WebAssembly.Global({ value: 'i32', mutable: true }, 1);
    let instance;

    g.value = {
        valueOf() {
            instance = new WebAssembly.Instance(module, { env: { g } });
            assert.eq(instance.exports.get(), 1, 'not written yet');

            return 2;
        },
    };

    assert.eq(g.value, 2, 'JS sees the value');
    assert.eq(instance.exports.get(), 2, 'the module sees the value');
}
