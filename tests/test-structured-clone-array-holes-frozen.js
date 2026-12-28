import assert from 'neko:assert';

// The copy of an array that can't be changed has the same holes and properties, and can be changed.

for (const protect of [ Object.freeze, Object.seal, Object.preventExtensions ]) {
    const list = structuredClone(protect(Object.assign([ , 2, , ], { name: 'x' })));

    assert.eq(list, Object.assign([ , 2, , ], { name: 'x' }), `${protect.name}: holes and properties`);
    assert.ok(Object.isExtensible(list), `${protect.name}: the copy is extensible`);

    list[0] = 1;
    list[1] = 'changed';
    list.name = 'y';
    list.length = 2;
    assert.eq(list, Object.assign([ 1, 'changed' ], { name: 'y' }), `${protect.name}: the copy can be changed`);
}
