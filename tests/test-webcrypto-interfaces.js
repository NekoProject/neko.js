import assert from 'neko:assert';

// Crypto, SubtleCrypto and CryptoKey are globals. Libraries tell a key by instanceof or by its
// Symbol.toStringTag.

const { subtle } = crypto;
const data = new Uint8Array(16);
const ecdsa = { name: 'ECDSA', namedCurve: 'P-256' };
const { publicKey, privateKey } = await subtle.generateKey(ecdsa, true, [ 'sign', 'verify' ]);
const keys = {
    generated: await subtle.generateKey({ name: 'AES-GCM', length: 128 }, false, [ 'encrypt' ]),
    'public': publicKey,
    'private': privateKey,
    imported: await subtle.importKey('raw', data, 'HKDF', false, [ 'deriveKey' ]),
};

keys.derived = await subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: data, info: data }, keys.imported, { name: 'AES-GCM', length: 128 }, false,
    [ 'encrypt' ]);

for (const [ label, key ] of Object.entries(keys)) {
    assert.ok(key instanceof CryptoKey, `${label}: instanceof`);
    assert.eq(key[Symbol.toStringTag], 'CryptoKey', `${label}: Symbol.toStringTag`);

    const names = [];

    for (const name in key) {
        names.push(name);
    }

    assert.eq(names.sort(), [ 'algorithm', 'extractable', 'type', 'usages' ], `${label}: enumerable properties`);
}

assert.ok(crypto instanceof Crypto);
assert.ok(subtle instanceof SubtleCrypto);
assert.eq(String(crypto), '[object Crypto]');
assert.eq(String(subtle), '[object SubtleCrypto]');
assert.ok(crypto.subtle === subtle, 'always the same object');

for (const Interface of [ Crypto, SubtleCrypto, CryptoKey ]) {
    assert.eq(Object.getOwnPropertyDescriptor(globalThis, Interface.name).enumerable, false, Interface.name);

    // The arguments are what a key is made of internally.
    for (const args of [ [], [ 'secret', true, { name: 'AES-GCM', length: 128 }, [ 'encrypt' ], data ] ]) {
        let error;

        try {
            new Interface(...args);
        } catch (e) {
            error = e;
        }

        assert.ok(error instanceof TypeError, `new ${Interface.name}() is not allowed (${error})`);
        assert.eq(error.message, 'Illegal constructor');
    }
}
