import assert from 'neko:assert';

// The names of properties are written after all values. By then the object with the only property of that
// name can be gone.

const COUNT = 30;
const list = [];

for (let i = 0; i < COUNT; i++) {
    Object.defineProperty(list, i, {
        enumerable: true,
        get: () => ({ [`name-${i}-${'x'.repeat(i)}`]: i })
    });
}

assert.eq(
    structuredClone(list),
    Array.from({ length: COUNT }, (_, i) => ({ [`name-${i}-${'x'.repeat(i)}`]: i })),
    'names of objects that a getter returned'
);

const written = { [`written-${COUNT}`]: 1 };
const value = [ written, 0 ];

Object.defineProperty(value, 1, {
    enumerable: true,
    get() {
        delete written[`written-${COUNT}`];

        // Takes the memory of the name.
        return Array.from({ length: COUNT }, (_, i) => ({ [`another-${i}`]: i }));
    }
});

const copy = structuredClone(value);

assert.eq(copy[0], { [`written-${COUNT}`]: 1 }, 'name of a property that a getter deleted after it was written');
assert.eq(copy[1][COUNT - 1], { [`another-${COUNT - 1}`]: COUNT - 1 }, 'names that came after it');
