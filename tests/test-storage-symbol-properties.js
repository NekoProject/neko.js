import assert from 'neko:assert';


// A symbol is an ordinary property of a Storage, not an item.
const symbol = Symbol('s');

assert.notOk(symbol in sessionStorage, 'missing');
assert.eq(sessionStorage[symbol], undefined, 'reading a missing symbol');

sessionStorage[symbol] = 5;

assert.ok(symbol in sessionStorage, 'in');
assert.eq(sessionStorage[symbol], 5, 'the value is not converted');
assert.eq(sessionStorage.length, 0, 'no item is stored');
assert.deepEqual(Object.keys(sessionStorage), [], 'no key is listed');
assert.deepEqual(Object.getOwnPropertySymbols(sessionStorage), [ symbol ], 'the symbol is listed');

assert.ok(delete sessionStorage[symbol], 'delete');
assert.notOk(symbol in sessionStorage, 'in after delete');
