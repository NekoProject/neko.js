import assert from 'neko:assert';

// Unlike structuredClone(), neko.engine.serialize() keeps properties with a symbol as their key, and
// throws a TypeError for a value that it can't write.

const { serialize, deserialize } = neko.engine;
const key = Symbol.for('key');
const copy = deserialize(serialize({ [key]: { n: 1 }, a: 2 }));

assert.eq(copy[key], { n: 1 }, 'property with a symbol as its key');
assert.eq(copy.a, 2, 'property with a string as its key');
assert.throws(() => serialize([ new WeakMap() ]), TypeError, 'a value that can not be written');
