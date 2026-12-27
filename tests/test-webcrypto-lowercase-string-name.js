import assert from 'neko:assert';

// An algorithm given as a string is the same as an object with that name, so the key gets the name as
// the standard writes it, and works with every other method.

const { subtle } = crypto;
const data = new Uint8Array(16).fill(7);

for (const [ name, usages, alg ] of [
    [ 'AES-CBC', [ 'encrypt' ], 'A128CBC' ],
    [ 'AES-CTR', [ 'encrypt' ], 'A128CTR' ],
    [ 'AES-GCM', [ 'encrypt' ], 'A128GCM' ],
    [ 'AES-KW', [ 'wrapKey' ], 'A128KW' ],
]) {
    const key = await subtle.importKey('raw', data, name.toLowerCase(), true, usages);

    assert.eq(key.algorithm.name, name);
    assert.eq(new Uint8Array(await subtle.exportKey('raw', key)), data, `${name}: raw export`);
    assert.eq((await subtle.exportKey('jwk', key)).alg, alg);
}

for (const name of [ 'HKDF', 'PBKDF2' ]) {
    const params = { name, hash: 'SHA-256', salt: data, info: data, iterations: 1 };
    const key = await subtle.importKey('raw', data, name.toLowerCase(), false, [ 'deriveBits' ]);

    assert.eq(key.algorithm.name, name);
    assert.eq((await subtle.deriveBits(params, key, 128)).byteLength, 16, `${name}: deriveBits`);
}

for (const name of [ 'Ed25519', 'X25519' ]) {
    const { publicKey } = await subtle.generateKey(name.toUpperCase(), true, name === 'Ed25519' ? [ 'sign' ] : [ 'deriveBits' ]);

    assert.eq(publicKey.algorithm.name, name);
    assert.eq((await subtle.importKey('raw', await subtle.exportKey('raw', publicKey), name.toLowerCase(), true, [])).algorithm.name, name);
}
