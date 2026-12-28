import assert from 'neko:assert';

// TextEncoder converts what it gets to a string first, like every Web API that takes one.

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const encode = (...args) => decoder.decode(encoder.encode(...args));

assert.eq([ ...encoder.encode(123) ], [ 49, 50, 51 ]);
assert.eq(encode(null), 'null');
assert.eq(encode(false), 'false');
assert.eq(encode(10n), '10');
assert.eq(encode(new String('ab')), 'ab');
assert.eq(encode([ 1, 'é' ]), '1,é');
assert.eq(encode({ toString: () => '€' }), '€');
assert.eq(encode({ [Symbol.toPrimitive]: hint => hint }), 'string');
assert.eq(encode({ toString: () => 'a\ud800b' }), 'a\ufffdb', 'a lone surrogate is replaced');

// Only undefined stands for the default.
assert.eq(encode(), '');
assert.eq(encode(undefined), '');

assert.throws(() => encoder.encode(Symbol('x')), TypeError);
assert.throws(() => encoder.encode(Object.create(null)), TypeError);
assert.throws(() => encoder.encode({
    toString() {
        throw new RangeError('no string');
    },
}), RangeError, 'an error of the conversion gets to the caller');
