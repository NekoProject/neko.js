import assert from 'neko:assert';

// The copy of an array that can't be changed can be.

for (const protect of [ Object.freeze, Object.seal, Object.preventExtensions ]) {
    const { list } = structuredClone({ list: protect([ 1, 2 ]) });

    assert.ok(Array.isArray(list), `${protect.name}: the copy is an array`);
    assert.eq(Reflect.ownKeys(list), [ '0', '1', 'length' ], `${protect.name}: it has no other properties`);
    assert.ok(Object.isExtensible(list), `${protect.name}: the copy is extensible`);

    list[0] = 5;
    list.push(3);
    list.shift();
    assert.eq(list, [ 2, 3 ], `${protect.name}: the copy can be changed`);
}
