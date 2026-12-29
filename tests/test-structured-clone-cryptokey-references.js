import assert from 'neko:assert';

const { subtle } = crypto;
const key = await subtle.generateKey({ name: 'AES-GCM', length: 128 }, false, [ 'encrypt', 'decrypt' ]);
const other = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [ 'encrypt' ]);
const copy = structuredClone({ a: key, b: [ key, other ], map: new Map([ [ key, key ] ]), set: new Set([ other ]) });

// A key that is there several times is one key in the copy as well.
assert.ok(copy.a instanceof CryptoKey);
assert.is(copy.b[0], copy.a);
assert.is(copy.map.get(copy.a), copy.a);
assert.ok(copy.set.has(copy.b[1]));
assert.ok(copy.a !== copy.b[1]);
assert.eq(copy.a.algorithm.length, 128);
assert.eq(copy.b[1].algorithm.length, 256);

const twice = structuredClone(structuredClone(key));

assert.ok(twice instanceof CryptoKey);
assert.eq(twice.usages, [ 'encrypt', 'decrypt' ]);

// What the getters returned is copied like any other object: it is not a part of the key.
const hmac = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, [ 'sign' ]);
const { algorithm, usages } = hmac;
const parts = structuredClone({ algorithm, hash: algorithm.hash, usages, key: hmac });

assert.eq(parts.key.algorithm, algorithm);
assert.ok(parts.key.algorithm !== parts.algorithm);
assert.ok(parts.key.algorithm.hash !== parts.hash);
assert.ok(parts.key.usages !== parts.usages);
parts.algorithm.name = 'none';
parts.hash.name = 'none';
parts.usages.push('verify');
assert.eq(parts.key.algorithm, algorithm);
assert.eq(parts.key.usages, [ 'sign' ]);

// The getters always return the same object, as those of the original do.
assert.is(parts.key.algorithm, parts.key.algorithm);
assert.is(parts.key.usages, parts.key.usages);
assert.throws(() => structuredClone([ key, () => {} ]), DOMException);
