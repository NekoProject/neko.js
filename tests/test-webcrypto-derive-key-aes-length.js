import assert from 'neko:assert';

// deriveKey() needs a valid length for an AES key: null must not stand for as much as there is.

const { subtle } = crypto;
const bytes = new Uint8Array(16);
const usages = [ 'deriveKey' ];
const bases = {};

for (const algorithm of [ { name: 'ECDH', namedCurve: 'P-256' }, { name: 'X25519' } ]) {
    const { privateKey, publicKey } = await subtle.generateKey(algorithm, false, usages);

    bases[algorithm.name] = [ { name: algorithm.name, public: publicKey }, privateKey ];
}

for (const name of [ 'HKDF', 'PBKDF2' ]) {
    bases[name] = [
        { name, hash: 'SHA-256', salt: bytes, info: bytes, iterations: 1 },
        await subtle.importKey('raw', bytes, name, false, usages),
    ];
}

for (const [ name, base ] of Object.entries(bases)) {
    const derive = length => subtle.deriveKey(...base, { name: 'AES-GCM', length }, false, [ 'encrypt' ]);

    assert.eq((await derive(256)).algorithm.length, 256, name);

    for (const length of [ undefined, null, 0, 64 ]) {
        const error = await derive(length).then(() => null, e => e);

        assert.eq(error?.name, 'OperationError', `${name}: ${length}`);
    }
}
