import assert from 'neko:assert';

// A key lists each of its usages once, in the order of the standard, however they were given.

const { subtle } = crypto;
const bytes = new Uint8Array(32).fill(7);
const hash = 'SHA-256';
const aesGiven = [ 'unwrapKey', 'encrypt', 'wrapKey', 'decrypt', 'encrypt', 'unwrapKey' ];
const aesUsages = [ 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey' ];
const deriveGiven = [ 'deriveBits', 'deriveKey', 'deriveBits' ];
const deriveUsages = [ 'deriveKey', 'deriveBits' ];

const wrappingKey = await subtle.importKey('raw', bytes, 'AES-KW', false, [ 'wrapKey', 'unwrapKey' ]);
const hkdfKey = await subtle.importKey('raw', bytes, 'HKDF', false, deriveGiven);

assert.eq(hkdfKey.usages, deriveUsages, 'HKDF');

for (const [ algorithm, given, usages ] of [
    [ { name: 'HMAC', hash, length: 256 }, [ 'verify', 'sign', 'verify' ], [ 'sign', 'verify' ] ],
    [ { name: 'HMAC', hash, length: 256 }, [ 'sign', 'sign' ], [ 'sign' ] ],
    [ { name: 'AES-GCM', length: 256 }, aesGiven, aesUsages ],
    [ { name: 'AES-KW', length: 256 }, [ 'unwrapKey', 'wrapKey', 'unwrapKey' ], [ 'wrapKey', 'unwrapKey' ] ],
]) {
    const { name } = algorithm;
    const imported = await subtle.importKey('raw', bytes, algorithm, true, given);
    const wrapped = await subtle.wrapKey('raw', imported, wrappingKey, 'AES-KW');
    const unwrapped = await subtle.unwrapKey('raw', wrapped, wrappingKey, 'AES-KW', algorithm, true, given);
    const derived = await subtle.deriveKey({ name: 'HKDF', hash, salt: bytes, info: bytes }, hkdfKey, algorithm, true, given);
    const generated = await subtle.generateKey(algorithm, true, given);

    for (const [ method, key ] of Object.entries({ imported, unwrapped, derived, generated })) {
        assert.eq(key.usages, usages, `${name}: ${method}`);
        assert.eq((await subtle.exportKey('jwk', key)).key_ops, usages, `${name}: key_ops, ${method}`);
    }
}

for (const [ algorithm, given, privateUsages, publicUsages ] of [
    [ { name: 'ECDSA', namedCurve: 'P-256' }, [ 'verify', 'sign', 'verify', 'sign' ], [ 'sign' ], [ 'verify' ] ],
    [ { name: 'ECDH', namedCurve: 'P-256' }, deriveGiven, deriveUsages, [] ],
    [ { name: 'Ed25519' }, [ 'verify', 'sign', 'verify', 'sign' ], [ 'sign' ], [ 'verify' ] ],
    [ { name: 'X25519' }, deriveGiven, deriveUsages, [] ],
]) {
    const { name } = algorithm;
    const { privateKey, publicKey } = await subtle.generateKey(algorithm, true, given);

    assert.eq(privateKey.usages, privateUsages, `${name}: private key`);
    assert.eq(publicKey.usages, publicUsages, `${name}: public key`);

    const pkcs8 = await subtle.exportKey('pkcs8', privateKey);
    const imported = await subtle.importKey('pkcs8', pkcs8, algorithm, true, [ ...privateUsages, ...privateUsages ]);

    assert.eq(imported.usages, privateUsages, `${name}: imported private key`);
}
