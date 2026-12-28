// WebAssembly.Table converts its arguments by the rules of WebIDL, like Node.js, and rejects
// what it can't convert (NJS-89).

import assert from 'neko:assert';

const { Table } = WebAssembly;
const create = (properties, ...value) => new Table({ element: 'externref', initial: 1, ...properties }, ...value);

assert.eq([ Table.length, Table.prototype.get.length, Table.prototype.set.length, Table.prototype.grow.length ],
    [ 1, 1, 1, 1 ], 'the optional arguments do not count');

// The descriptor
for (const descriptor of [ undefined, null, 1, 'x' ]) {
    assert.throws(() => new Table(descriptor), TypeError, `descriptor ${descriptor}`);
}

for (const element of [ undefined, null, 'i32', 'any', {} ]) {
    assert.throws(() => create({ element }), TypeError, `element ${element}`);
}

assert.eq(create({ element: { toString: () => 'anyfunc' } }).get(0), null, 'element is converted to a string');
assert.eq(new Table(Object.assign(() => {}, { element: 'anyfunc', initial: 3 })).length, 3, 'a function is an object');

for (const number of [ -1, NaN, Infinity, 2 ** 32, 'x', 1n, Symbol('x'), {} ]) {
    assert.throws(() => create({ initial: number }), TypeError, `initial ${String(number)}`);
    assert.throws(() => create({ maximum: number }), TypeError, `maximum ${String(number)}`);
}

assert.throws(() => create({ initial: undefined }), TypeError, 'initial is required');
assert.eq(create({ initial: '2' }).length, 2);
assert.eq(create({ initial: 1.7 }).length, 1);
assert.eq(create({ initial: null }).length, 0);
assert.eq(create({ initial: 2, maximum: '3' }).grow(1), 2);
assert.eq(create({ maximum: undefined }).grow(1), 1);
assert.eq(create({ maximum: 2 ** 32 - 1 }).length, 1);
assert.throws(() => create({ initial: 2, maximum: 1 }), RangeError, 'maximum below initial');

{
    const order = [];

    new Table({
        get maximum() {
            return void order.push('maximum');
        },
        get initial() {
            return order.push('initial');
        },
        get element() {
            order.push('element');

            return 'anyfunc';
        },
    });
    assert.eq(order, [ 'element', 'initial', 'maximum' ], 'each property is read once');
}

// Indexes and lengths
{
    const t = create({ initial: 2 }, 'a');

    for (const number of [ undefined, -1, -0.5, NaN, Infinity, 2 ** 32, 'x', 1n ]) {
        assert.throws(() => t.get(number), TypeError, `get(${String(number)})`);
        assert.throws(() => t.set(number, 'b'), TypeError, `set(${String(number)})`);
        assert.throws(() => t.grow(number), TypeError, `grow(${String(number)})`);
    }

    for (const index of [ 2, 2 ** 32 - 1 ]) {
        assert.throws(() => t.get(index), RangeError, `get(${index})`);
        assert.throws(() => t.set(index, 'b'), RangeError, `set(${index})`);
    }

    assert.eq([ t.length, t.get(0), t.get(1) ], [ 2, 'a', 'a' ], 'nothing has changed');
    t.set('1', 'b');
    assert.eq(t.get(1.9), 'b');
    assert.eq(t.grow('1', 'c'), 2);
    assert.eq(t.get({ valueOf: () => 2 }), 'c');
    assert.eq(t.grow(0), 3);
    assert.is(t.set(0, 'd'), undefined, 'set() returns nothing');
}

// Functions
{
    const t = create({ element: 'anyfunc' });
    const js = () => 1;

    for (const value of [ js, 1, 'x', {} ]) {
        assert.throws(() => create({ element: 'anyfunc' }, value), TypeError, 'an initial value');
        assert.throws(() => t.set(0, value), TypeError, 'set()');
        assert.throws(() => t.grow(1, value), TypeError, 'grow()');
        assert.throws(() => t.grow(0, value), TypeError, 'grow() by nothing');
    }

    assert.throws(() => t.set(0, undefined), TypeError, 'undefined is not a reference to a function');
    assert.throws(() => t.grow(1, undefined), TypeError);
    assert.throws(() => t.set(1, js), RangeError, 'the index is checked first');
    assert.eq([ t.length, t.get(0) ], [ 1, null ], 'nothing has changed');
    assert.eq(create({ element: 'anyfunc', initial: 0 }, js).length, 0, 'an initial value that is not used');
}

// The same for a table that a module uses
// (module (import "env" "t" (table 0 funcref)))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 0,
]));

{
    const t = create({ element: 'anyfunc' });
    const js = () => 1;

    new WebAssembly.Instance(module, { env: { t } });
    assert.throws(() => t.get(-1), TypeError);
    assert.throws(() => t.get(2 ** 32), TypeError);
    assert.throws(() => t.get(1), RangeError);
    assert.throws(() => t.set(1, null), RangeError);
    assert.throws(() => t.set(1, js), RangeError);
    assert.throws(() => t.set(0, js), TypeError);
    assert.throws(() => t.set(0, undefined), TypeError);
    assert.throws(() => t.grow(1, js), TypeError);
    assert.throws(() => t.grow(-1), TypeError);
    t.set('0');
    assert.eq(t.grow('1'), 1);
    assert.eq([ t.length, t.get(0), t.get(1) ], [ 2, null, null ]);
}

// Converting an argument can run code that makes a module use the table.
{
    const t = create({ element: 'anyfunc' });

    t.set({ valueOf: () => (new WebAssembly.Instance(module, { env: { t } }), t.grow(1)) }, null);
    assert.eq(t.length, 2);
}
