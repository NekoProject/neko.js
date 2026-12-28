import assert from 'neko:assert';

// A record that is deleted while an iterator is at it stays in the Map or Set until the iterator moves on.

const map = new Map([ [ 1, 'a' ], [ 2, 'b' ], [ 3, 'c' ] ]);
const keys = map.keys();

keys.next();
map.delete(1);
assert.eq([ ...structuredClone(map) ], [ [ 2, 'b' ], [ 3, 'c' ] ], 'Map');

const [ mapCopy, afterMap ] = structuredClone([ map, 'after' ]);

assert.eq([ ...mapCopy ], [ [ 2, 'b' ], [ 3, 'c' ] ], 'Map in an array');
assert.eq(afterMap, 'after', 'the value after the Map');

const set = new Set([ 1, 2, 3 ]);
const copies = [];

for (const value of set) {
    set.delete(value);
    copies.push([ ...structuredClone(set) ]);
}

assert.eq(copies, [ [ 2, 3 ], [ 3 ], [] ], 'Set in a loop that deletes its values');
assert.eq(keys.next().value, 2, 'the iterator goes on');
