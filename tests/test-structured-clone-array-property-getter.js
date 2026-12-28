import assert from 'neko:assert';

// The getters of properties that are not elements.

let read = 0;
const list = Object.defineProperty([ 1, 2 ], 'size', {
    enumerable: true,
    get() {
        read++;

        return { length: this.length };
    }
});

assert.eq(structuredClone(list), Object.assign([ 1, 2 ], { size: { length: 2 } }), 'the copy has the value');
assert.eq(read, 1, 'the getter is called once');

const reason = new RangeError('stop');
let thrown;

try {
    structuredClone(Object.defineProperty([ 1 ], 'fails', {
        enumerable: true,
        get() {
            throw reason;
        }
    }));
} catch (error) {
    thrown = error;
}

assert.is(thrown, reason, 'what the getter throws is thrown');

// The names are written after all values. By then a getter can have deleted the only property of that name.
const COUNT = neko.env.TJS_GC_STRESS ? 10 : 200;

for (let i = 0; i < COUNT; i++) {
    const name = `written-${i}`;
    const written = Object.assign([ 1 ], { [name]: i });
    const deletes = Object.defineProperty([], 'getter', {
        enumerable: true,
        get() {
            delete written[name];

            // Takes the memory of the name.
            return Array.from({ length: 30 }, (_, n) => ({ [`other-${i}-${n}`]: n }));
        }
    });
    const [ first, second ] = structuredClone([ written, deletes ]);

    assert.eq(Object.entries(first), [ [ '0', 1 ], [ name, i ] ], `${name}: it is copied`);
    assert.eq(second.getter[29], { [`other-${i}-29`]: 29 }, `${name}: so are the names after it`);
}
