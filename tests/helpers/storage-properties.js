import assert from 'neko:assert';

const storage = globalThis[neko.args.at(-1)];

for (const key of [ 'k', '', '1', 'a\0b' ]) {
    const name = JSON.stringify(key);

    storage[key] = 'v';
    storage.setItem('other', 'w');

    assert.ok(key in storage, `${name}: in`);
    assert.ok(Object.hasOwn(storage, key), `${name}: Object.hasOwn()`);
    assert.ok(storage.hasOwnProperty(key), `${name}: hasOwnProperty()`);
    assert.deepEqual(
        Object.getOwnPropertyDescriptor(storage, key),
        { value: 'v', writable: true, enumerable: true, configurable: true },
        `${name}: descriptor`
    );
    assert.deepEqual(Object.keys(storage), [ key, 'other' ], `${name}: Object.keys()`);
    assert.deepEqual({ ...storage }, { [key]: 'v', other: 'w' }, `${name}: spread`);

    const enumerated = [];

    for (const property in storage) {
        if (Object.hasOwn(storage, property)) {
            enumerated.push(property);
        }
    }

    assert.deepEqual(enumerated, [ key, 'other' ], `${name}: for-in`);

    assert.ok(delete storage[key], `${name}: delete`);
    assert.eq(storage.getItem(key), null, `${name}: the item is gone`);
    assert.eq(storage[key], undefined, `${name}: the property is gone`);
    assert.notOk(key in storage, `${name}: in after delete`);
    assert.deepEqual(Object.keys(storage), [ 'other' ], `${name}: Object.keys() after delete`);
    assert.eq(storage.length, 1, `${name}: length after delete`);
    assert.ok(delete storage[key], `${name}: delete without an item`);

    storage.clear();
}
