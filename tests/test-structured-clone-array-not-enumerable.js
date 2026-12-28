import assert from 'neko:assert';

const list = [ 1, 2, 3 ];

Object.defineProperty(list, 1, { enumerable: false });

const copy = structuredClone(list);

assert.eq(copy.length, 3, 'the length stays the same');
assert.eq(Reflect.ownKeys(copy), [ '0', '2', 'length' ], 'an element that is not enumerable becomes a hole');
assert.eq([ copy[0], copy[2] ], [ 1, 3 ], 'the others keep their index');

let read = 0;
const named = Object.defineProperties([ 1 ], {
    hidden: { value: 'x' },
    getter: { get: () => ++read },
    shown: { value: 'y', enumerable: true }
});

assert.eq(Reflect.ownKeys(structuredClone(named)), [ '0', 'length', 'shown' ], 'other properties');
assert.eq(read, 0, 'the getter of such a property is not called');
