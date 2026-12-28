import assert from 'neko:assert';


// An item can have the name of a member of the prototype. As in Node.js, the property is still
// that member, and deleting it removes the item.
for (const key of [ 'length', 'getItem', 'clear', 'constructor', 'toString', 'hasOwnProperty' ]) {
    const member = typeof sessionStorage[key];

    sessionStorage[key] = 'v';

    assert.eq(sessionStorage.getItem(key), 'v', `${key}: stored`);
    assert.eq(typeof sessionStorage[key], member, `${key}: the member is not replaced`);
    assert.ok(key in sessionStorage, `${key}: in`);
    assert.notOk(Object.hasOwn(sessionStorage, key), `${key}: not an own property`);
    assert.deepEqual(Object.keys(sessionStorage), [], `${key}: not listed`);

    assert.ok(delete sessionStorage[key], `${key}: delete`);
    assert.eq(sessionStorage.getItem(key), null, `${key}: the item is gone`);
    assert.eq(typeof sessionStorage[key], member, `${key}: the member is still there`);
    assert.eq(sessionStorage.length, 0, `${key}: nothing is left`);
}
