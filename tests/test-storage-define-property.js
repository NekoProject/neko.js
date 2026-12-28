import assert from 'neko:assert';


// Defining a property stores an item. What an item can't be is refused.
Object.defineProperty(sessionStorage, 'k', { value: 1 });
assert.eq(sessionStorage.getItem('k'), '1', 'the value is stored as a string');
assert.deepEqual(Object.entries(sessionStorage), [ [ 'k', '1' ] ], 'the item is listed');

assert.throws(() => Object.defineProperty(sessionStorage, 'a', { get: () => 1 }), TypeError, 'an accessor');
assert.throws(
    () => Object.defineProperty(sessionStorage, 'a', { value: 1, configurable: false }),
    TypeError,
    'a property that can not be deleted'
);
assert.notOk('a' in sessionStorage, 'nothing is stored');

assert.throws(() => Object.freeze(sessionStorage), TypeError, 'freezing');
assert.ok(Object.isExtensible(sessionStorage), 'items can still be added');
assert.deepEqual(Object.keys(sessionStorage), [ 'k' ], 'items can still be listed');
