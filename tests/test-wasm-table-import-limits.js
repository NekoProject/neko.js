// An imported Table has to match what the module declares: the type of its elements, at least
// as many of them, and not a larger maximum (NJS-89).

import assert from 'neko:assert';

const { Instance, LinkError, Table } = WebAssembly;
const create = (initial, maximum, element = 'anyfunc') => new Table({ element, initial, maximum });

// (module (import "env" "t" (table $t 2 funcref))
//         (func (export "size") (result i32) (table.size $t)))
const open = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 112, 0, 2,
    3, 2, 1, 0,
    7, 8, 1, 4, 115, 105, 122, 101, 0, 0,
    10, 7, 1, 5, 0, 252, 16, 0, 11,
]));
// (module (import "env" "t" (table $t 2 5 funcref))
//         (func (export "size") (result i32) (table.size $t)))
const limited = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 12, 1, 3, 101, 110, 118, 1, 116, 1, 112, 1, 2, 5,
    3, 2, 1, 0,
    7, 8, 1, 4, 115, 105, 122, 101, 0, 0,
    10, 7, 1, 5, 0, 252, 16, 0, 11,
]));
// (module (import "env" "t" (table $t 0 externref))
//         (func (export "size") (result i32) (table.size $t)))
const values = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 5, 1, 96, 0, 1, 127,
    2, 11, 1, 3, 101, 110, 118, 1, 116, 1, 111, 0, 0,
    3, 2, 1, 0,
    7, 8, 1, 4, 115, 105, 122, 101, 0, 0,
    10, 7, 1, 5, 0, 252, 16, 0, 11,
]));
const sizeIn = (module, t) => new Instance(module, { env: { t } }).exports.size();

assert.eq(sizeIn(open, create(2)), 2);
assert.eq(sizeIn(open, create(3, 4)), 3, 'a maximum that the module does not declare');
assert.eq(sizeIn(limited, create(2, 5)), 2);
assert.eq(sizeIn(limited, create(3, 4)), 3, 'a smaller maximum');
assert.eq(sizeIn(limited, create(2, 2)), 2);
assert.eq(sizeIn(values, create(1, undefined, 'externref')), 1);

function refuses(module, t, message) {
    const before = t.length;

    assert.throws(() => sizeIn(module, t), LinkError, message);
    assert.eq(t.length, before);
}

refuses(open, create(1), 'too few elements');
refuses(limited, create(1, 5), 'too few elements, with a maximum');
refuses(limited, create(2), 'no maximum');
refuses(limited, create(2, 6), 'a larger maximum');
refuses(open, create(2, undefined, 'externref'), 'externref for funcref');
refuses(values, create(2), 'funcref for externref');

// The length counts, not what it was at first.
{
    const t = create(1, 5);

    refuses(limited, t, 'before growing');
    t.grow(1);
    assert.eq(sizeIn(limited, t), 2, 'after growing');
    t.grow(1);
    assert.eq(sizeIn(limited, t), 3, 'after growing while a module uses it');
}

try {
    sizeIn(limited, create(2, 6));
    assert.fail('unreachable');
} catch (e) {
    assert.ok(e.message.includes(' 6 ') && e.message.includes(' 5'), `the message has both maximums: ${e.message}`);
}
