// A module takes a value for an i64 only if ToBigInt() does: no Number, which would
// otherwise lose its upper 32 bits or its fraction. As in Node.js.

import assert from 'neko:assert';

// (module
//   (table (export "table") 1 funcref)
//   (global (export "global") (mut i64) (i64.const 5))
//   (func $f (export "f") (param i64) (result i64) local.get 0)
//   (elem (i32.const 0) $f))
const { f, table, global } = new WebAssembly.Instance(new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 6, 1, 96, 1, 126, 1, 126,
    3, 2, 1, 0,
    4, 4, 1, 112, 0, 1,
    6, 6, 1, 126, 1, 66, 5, 11,
    7, 22, 3,
    5, 116, 97, 98, 108, 101, 1, 0,
    6, 103, 108, 111, 98, 97, 108, 3, 0,
    1, 102, 0, 0,
    9, 7, 1, 0, 65, 0, 11, 1, 0,
    10, 6, 1, 4, 0, 32, 0, 11,
]))).exports;

// (module (import "m" "g" (global (mut i64))))
const importer = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 8, 1, 1, 109, 1, 103, 3, 126, 1,
]));

const created = new WebAssembly.Global({ value: 'i64', mutable: true }, 5n);
const imported = new WebAssembly.Global({ value: 'i64', mutable: true }, 5n);

new WebAssembly.Instance(importer, { m: { g: imported } });

function setterOf(target) {
    return value => {
        target.value = 5n;

        try {
            target.value = value;
        } catch (e) {
            assert.is(target.value, 5n, 'a value that is refused changes nothing');
            throw e;
        }

        return target.value;
    };
}

const conversions = {
    'an exported function': f,
    'a function of a table': table.get(0),
    'an exported Global': setterOf(global),
    'a Global': setterOf(created),
    'an imported Global': setterOf(imported),
    'the constructor of Global': value => new WebAssembly.Global({ value: 'i64' }, value).value,
};

const error = new RangeError('from valueOf');

for (const [ name, convert ] of Object.entries(conversions)) {
    for (const [ value, expected ] of [
        [ 7n, 7n ],
        [ '7', 7n ],
        [ '', 0n ],
        [ true, 1n ],
        [ Object(7n), 7n ],
        [ 2n ** 63n, -(2n ** 63n) ],
        [ 2n ** 64n + 3n, 3n ],
    ]) {
        assert.is(convert(value), expected, `${typeof value} ${value} for ${name}`);
    }

    for (const value of [ 5, 0, -1, 2 ** 40, 5.5, NaN, null, Symbol('s'), Object(5), new Date(5) ]) {
        assert.throws(() => convert(value), TypeError, `${String(value)} for ${name}`);
    }

    for (const value of [ 'abc', '5.5', '5n', {} ]) {
        assert.throws(() => convert(value), SyntaxError, `'${value}' for ${name}`);
    }

    // A second conversion would get a value that is fine.
    for (const first of [ () => 5, () => {
        throw error;
    } ]) {
        let count = 0;
        const value = { valueOf: () => (count++ === 0 ? first() : 5n) };

        assert.throws(() => convert(value), e => e === error || e instanceof TypeError);
        assert.eq(count, 1, `${name} converts a value once`);
    }
}

for (const name of Object.keys(conversions).filter(name => name !== 'the constructor of Global')) {
    assert.throws(() => conversions[name](undefined), TypeError, `undefined for ${name}`);
}
