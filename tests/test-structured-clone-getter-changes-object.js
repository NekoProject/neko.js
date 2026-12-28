import assert from 'neko:assert';

// A getter changes the object that is being copied. The keys are those from before the first
// getter, without those that are gone by the time it is their turn.

function cloneWith(change, rest) {
    const object = {
        get first() {
            change(object);

            return 1;
        }
    };

    Object.assign(object, rest);

    return structuredClone(object);
}

assert.eq(cloneWith(o => delete o.b, { b: 2, c: 3 }), { first: 1, c: 3 }, 'deletes a later property');
assert.eq(cloneWith(o => delete o.first, { b: 2 }), { first: 1, b: 2 }, 'deletes itself');
assert.eq(cloneWith(o => {
    o.b = { changed: true };
}, { b: 2 }), { first: 1, b: { changed: true } }, 'changes a later property');
assert.eq(cloneWith(o => {
    delete o.b;
    o.b = 'new';
}, { b: 2, c: 3 }), { first: 1, b: 'new', c: 3 }, 'deletes a later property and adds it again');
assert.eq(cloneWith(o => Object.defineProperty(o, 'b', { enumerable: false }), { b: 2, c: 3 }),
    { first: 1, b: 2, c: 3 }, 'hides a later property');
assert.eq(cloneWith(o => {
    for (let i = 0; i < 100; i++) {
        o[`new${i}`] = { i };
    }
}, { b: { n: 2 }, c: 'x' }), { first: 1, b: { n: 2 }, c: 'x' }, 'adds properties');

// The number of properties comes first in the data and takes two bytes from 128 on, so it gets smaller
// than the space for it. What follows the object shows whether it is still read from the right place.
for (const kept of [ 0, 1, 50, 126, 127, 128, 150 ]) {
    const many = {
        get first() {
            for (let i = kept; i < 200; i++) {
                delete many[`k${i}`];
            }

            return 1;
        }
    };
    const expected = { first: 1 };

    for (let i = 0; i < 200; i++) {
        many[`k${i}`] = i;

        if (i < kept) {
            expected[`k${i}`] = i;
        }
    }

    assert.eq(structuredClone([ many, 'after', { n: 1 } ]), [ expected, 'after', { n: 1 } ], `${kept} of 200 are left`);
}

const inherits = Object.create({ b: 'inherited' }, {
    a: {
        enumerable: true,
        get() {
            delete inherits.b;

            return 1;
        }
    }
});

inherits.b = 'own';
assert.eq(structuredClone(inherits), { a: 1 }, 'a deleted property is not read from the prototype');
