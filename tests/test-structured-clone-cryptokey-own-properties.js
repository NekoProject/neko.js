import assert from 'neko:assert';

// As in Node.js, the copy is only the key, without what a program added to it.

const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 128 }, false, [ 'encrypt' ]);

key.kid = 'a';
key.log = () => {};
Object.defineProperty(key, 'type', { enumerable: true, get: () => assert.fail('getter called') });

const copy = structuredClone(key);

assert.eq(Reflect.ownKeys(copy), []);
assert.eq(copy.type, 'secret');

// Not a key, only its prototype.
const fake = structuredClone(Object.create(CryptoKey.prototype, { a: { value: 1, enumerable: true } }));

assert.is(Object.getPrototypeOf(fake), Object.prototype);
assert.eq(fake, { a: 1 });
