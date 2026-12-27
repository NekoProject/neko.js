import assert from 'neko:assert';

// Algorithm names match in any case. The caller's object is only read, so it keeps its spelling and may
// as well be frozen.

const { subtle } = crypto;
const gcm = Object.freeze({ name: 'aes-gcm', iv: new Uint8Array(12) });
const frozen = params => Object.freeze({ ...params });

const generated = frozen({ name: 'aes-gcm', length: 128 });
const key = await subtle.generateKey(generated, true, [ 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey' ]);

assert.eq(key.algorithm.name, 'AES-GCM');
assert.eq(generated.name, 'aes-gcm');

const data = new Uint8Array(16).fill(7);
const ciphertext = await subtle.encrypt(gcm, key, data);

assert.eq(new Uint8Array(await subtle.decrypt(gcm, key, ciphertext)), data);

const wrapped = await subtle.wrapKey('raw', key, key, gcm);
const unwrapped = await subtle.unwrapKey('raw', wrapped, key, gcm, frozen({ name: 'aes-cbc' }), true, [ 'encrypt' ]);

assert.eq(unwrapped.algorithm.name, 'AES-CBC');

const hmac = await subtle.importKey('raw', data, frozen({ name: 'hmac', hash: 'sha-256' }), false, [ 'sign', 'verify' ]);
const signature = await subtle.sign(frozen({ name: 'hmac' }), hmac, data);

assert.eq(await subtle.verify(frozen({ name: 'hmac' }), hmac, signature, data), true);

const hkdf = await subtle.importKey('raw', data, frozen({ name: 'hkdf' }), false, [ 'deriveBits', 'deriveKey' ]);
const params = frozen({ name: 'hkdf', hash: 'sha-256', salt: data, info: data });

assert.eq((await subtle.deriveBits(params, hkdf, 128)).byteLength, 16);

const derived = await subtle.deriveKey(params, hkdf, frozen({ name: 'aes-ctr', length: 128 }), false, [ 'encrypt' ]);

assert.eq(derived.algorithm.name, 'AES-CTR');
assert.eq((await subtle.digest(frozen({ name: 'sha-256' }), data)).byteLength, 32);

// Not frozen, but still not to be written to.
const plain = { name: 'ecdsa', namedCurve: 'P-256' };

assert.eq((await subtle.generateKey(plain, false, [ 'sign' ])).privateKey.algorithm.name, 'ECDSA');
assert.eq(plain, { name: 'ecdsa', namedCurve: 'P-256' });
