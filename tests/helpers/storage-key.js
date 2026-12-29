import assert from 'neko:assert';

const storage = globalThis[neko.args.at(-1)];

assert.eq(storage.key(0), null, 'an empty storage has no first key');

storage.setItem('', 'a');
storage.setItem('b', 'c');

assert.eq(storage.key(0), '', 'an empty string is a key');
assert.eq(storage.key(1), 'b', 'the last key');
assert.eq(storage.key(2), null, 'past the last key');
assert.eq(storage.key(-1), null, 'a negative index');

// The index is converted to an unsigned 32-bit integer, as in Node.js.
assert.eq(storage.key(1.5), 'b', 'a fraction');
assert.eq(storage.key('1'), 'b', 'a string with a number');
assert.eq(storage.key(NaN), '', 'NaN');
assert.eq(storage.key(undefined), '', 'undefined');
assert.eq(storage.key('length'), '', 'the name of a property of arrays');
assert.eq(storage.key(2 ** 32), '', 'an index of more than 32 bits');

assert.throws(() => storage.key(), TypeError, 'no index at all');
