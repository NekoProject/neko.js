import assert from 'neko:assert';

// Enumerable getters of the object itself are read once, in the order of Object.keys().

const read = [];
const ordered = {};

for (const key of [ 'b', '2', 'a', '1' ]) {
    Object.defineProperty(ordered, key, {
        enumerable: true,
        get() {
            read.push(key);

            return {
                get inner() {
                    read.push(`${key}.inner`);

                    return key;
                }
            };
        }
    });
}

const copy = structuredClone(ordered);

assert.eq(read, [ '1', '1.inner', '2', '2.inner', 'b', 'b.inner', 'a', 'a.inner' ], 'each getter is read once, in order');
assert.eq(copy, { 1: { inner: '1' }, 2: { inner: '2' }, b: { inner: 'b' }, a: { inner: 'a' } }, 'values of the getters');
assert.eq(Object.getOwnPropertyDescriptor(copy, 'a').value, { inner: 'a' }, 'the copy has a value, not a getter');

assert.eq(
    structuredClone({
        n: 2,
        get double() {
            return this.n * 2;
        }
    }),
    { n: 2, double: 4 },
    'this is the object'
);

const onlySetter = structuredClone({ set k(value) {}, z: 1 });

assert.eq(Object.keys(onlySetter), [ 'k', 'z' ], 'a property with only a setter is copied');
assert.is(onlySetter.k, undefined, 'its value is undefined');

const shared = { n: 1 };
const twice = structuredClone({
    get a() {
        return shared;
    },
    get b() {
        return shared;
    },
    shared
});

assert.is(twice.a, twice.b, 'the same object from two getters is copied once');
assert.is(twice.a, twice.shared, 'the same object from a getter and a value is copied once');

const cyclic = {
    get me() {
        return cyclic;
    }
};
const cyclicCopy = structuredClone(cyclic);

assert.is(cyclicCopy.me, cyclicCopy, 'a getter can return the object itself');
assert.isNot(cyclicCopy, cyclic, 'the object itself is copied');

let notRead = 0;

class WithGetter {
    own = 1;

    get inherited() {
        return ++notRead;
    }
}

const hidden = Object.defineProperty(new WithGetter(), 'hidden', { get: () => ++notRead });

assert.eq(Object.keys(structuredClone(hidden)), [ 'own' ], 'getters of the class and hidden ones are not copied');
assert.eq(notRead, 0, 'and not read');
