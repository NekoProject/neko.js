import assert from 'neko:assert';

// An own property `algorithm` hides the getter of a key. The key must still only work with the
// algorithm, the hash and the curve it was made for.

const { subtle } = crypto;
const data = new Uint8Array(32).fill(7);
const replace = (key, algorithm) => Object.defineProperty(key, 'algorithm', { value: algorithm });

async function refused(promise, message) {
    const error = await promise.then(() => null, e => e);

    assert.eq(error?.name, 'InvalidAccessError', message);
}

const hmac = await subtle.importKey('raw', data, { name: 'HMAC', hash: 'SHA-256' }, true, [ 'sign' ]);

replace(hmac, { name: 'HMAC', hash: { name: 'SHA-512' }, length: 256 });
assert.eq((await subtle.sign('HMAC', hmac, data)).byteLength, 32);
assert.eq((await subtle.exportKey('jwk', hmac)).alg, 'HS256');

const aes = await subtle.importKey('raw', data, 'AES-GCM', true, [ 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey' ]);
const ctr = { name: 'AES-CTR', counter: new Uint8Array(16), length: 64 };
const gcm = { name: 'AES-GCM', iv: new Uint8Array(12) };

replace(aes, { name: 'AES-CTR', length: 128 });
await refused(subtle.encrypt(ctr, aes, data), 'encrypt');
await refused(subtle.decrypt(ctr, aes, data), 'decrypt');
await refused(subtle.wrapKey('raw', hmac, aes, ctr), 'wrapKey');
await refused(subtle.unwrapKey('raw', data, aes, ctr, 'AES-GCM', true, [ 'encrypt' ]), 'unwrapKey');
assert.eq(new Uint8Array(await subtle.decrypt(gcm, aes, await subtle.encrypt(gcm, aes, data))), data);
assert.eq((await subtle.exportKey('jwk', aes)).alg, 'A256GCM');

const ecdsa = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [ 'sign', 'verify' ]);

for (const key of [ ecdsa.privateKey, ecdsa.publicKey ]) {
    replace(key, { name: 'ECDSA', namedCurve: 'P-384' });
    assert.eq((await subtle.exportKey('jwk', key)).crv, 'P-256');
}

const algorithm = { name: 'ECDSA', hash: 'SHA-256' };
const signature = await subtle.sign(algorithm, ecdsa.privateKey, data);

assert.eq(signature.byteLength, 64);
assert.ok(await subtle.verify(algorithm, ecdsa.publicKey, signature, data));

const ecdh = await subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [ 'deriveBits' ]);

replace(ecdh.privateKey, { name: 'ECDH', namedCurve: 'P-384' });
assert.eq((await subtle.deriveBits({ name: 'ECDH', public: ecdh.publicKey }, ecdh.privateKey, null)).byteLength, 32);

for (const [ name, other ] of [ [ 'PBKDF2', 'HKDF' ], [ 'HKDF', 'PBKDF2' ] ]) {
    const key = await subtle.importKey('raw', data, name, false, [ 'deriveBits' ]);
    const params = { hash: 'SHA-256', salt: data, info: data, iterations: 1 };

    replace(key, { name: other });
    await refused(subtle.deriveBits({ name: other, ...params }, key, 256), `${name} as ${other}`);
    assert.eq((await subtle.deriveBits({ name, ...params }, key, 256)).byteLength, 32);
}
