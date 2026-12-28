import assert from 'neko:assert';

const { serialize, deserialize } = neko.engine;
let read = 0;

const copy = deserialize(serialize({
    get a() {
        read++;

        return { b: 1 };
    }
}));

assert.eq(copy, { a: { b: 1 } }, 'the copy has the value of the getter');
assert.eq(read, 1, 'the getter is read once');

const reason = new RangeError('stop');
let thrown;

try {
    serialize({
        get a() {
            throw reason;
        }
    });
} catch (error) {
    thrown = error;
}

assert.is(thrown, reason, 'what the getter throws is thrown');
