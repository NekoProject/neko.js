import assert from 'neko:assert';

// The getters of CryptoKey.prototype can be replaced. crypto.subtle must not use them.

const { subtle } = crypto;
const data = new Uint8Array(32).fill(7);
const hmac = { name: 'HMAC', hash: 'SHA-256' };
const key = await subtle.generateKey(hmac, false, [ 'verify' ]);
const { publicKey } = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [ 'sign', 'verify' ]);

async function refused(promise, name) {
    const error = await promise.then(() => null, e => e);

    assert.eq(error?.name, name);
}

for (const [ name, value ] of Object.entries({ type: 'private', extractable: true, usages: [ 'sign' ] })) {
    Object.defineProperty(CryptoKey.prototype, name, { get: () => value });
}

assert.eq([ key.type, key.extractable, key.usages ], [ 'private', true, [ 'sign' ] ]);

await refused(subtle.exportKey('raw', key), 'InvalidAccessError');
await refused(subtle.sign('HMAC', key, data), 'InvalidAccessError');
await refused(subtle.generateKey(hmac, false, []), 'SyntaxError');

const jwk = await subtle.exportKey('jwk', publicKey);

assert.notOk('d' in jwk);
assert.eq(jwk.key_ops, [ 'verify' ]);
