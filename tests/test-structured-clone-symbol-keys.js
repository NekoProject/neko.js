import assert from 'neko:assert';

// Properties with a symbol as their key and private fields are not copied.

const copy = structuredClone({
    a: 1,
    [Symbol('local')]: 2,
    [Symbol.for('registered')]: 3,
    nested: { [Symbol('nested')]: 4 }
});

assert.eq(Reflect.ownKeys(copy), [ 'a', 'nested' ], 'only the string keys are copied');
assert.eq(Reflect.ownKeys(copy.nested), [], 'also in a nested object');

let read = 0;

structuredClone({
    get [Symbol('getter')]() {
        return ++read;
    }
});
assert.eq(read, 0, 'the getter of such a property is not read');

class WithPrivate {
    #hidden = () => {};
    shown = 1;

    hasHidden() {
        return #hidden in this;
    }
}

const original = new WithPrivate();

assert.ok(original.hasHidden(), 'the original has the private field');
assert.eq(Reflect.ownKeys(structuredClone(original)), [ 'shown' ], 'the private field is not copied');
