import assert from 'neko:assert';

// HKDF and PBKDF2 keys have no length, so deriveKey() makes them of the whole secret.

const { subtle } = crypto;
const bytes = new Uint8Array(16);
const usages = [ 'deriveBits', 'deriveKey' ];
const targets = [ 'HKDF', 'PBKDF2' ];
const bitsOf = async key => {
    const params = { name: key.algorithm.name, hash: 'SHA-256', salt: bytes, info: bytes, iterations: 1 };

    return new Uint8Array(await subtle.deriveBits(params, key, 256));
};

for (const algorithm of [
    { name: 'ECDH', namedCurve: 'P-256' },
    { name: 'ECDH', namedCurve: 'P-384' },
    { name: 'ECDH', namedCurve: 'P-521' },
    { name: 'X25519' },
]) {
    const ours = await subtle.generateKey(algorithm, false, usages);
    const theirs = await subtle.generateKey(algorithm, false, usages);
    const params = { name: algorithm.name, public: theirs.publicKey };
    const secret = await subtle.deriveBits(params, ours.privateKey, null);

    for (const target of targets) {
        const label = `${algorithm.namedCurve ?? algorithm.name} to ${target}`;
        const expected = await bitsOf(await subtle.importKey('raw', secret, target, false, usages));

        // A length is no parameter of these algorithms, so it changes nothing.
        for (const type of [ target, target.toLowerCase(), { name: target }, { name: target, length: 128 } ]) {
            const key = await subtle.deriveKey(params, ours.privateKey, type, false, usages);

            assert.ok(key instanceof CryptoKey, label);
            assert.eq(key.type, 'secret', label);
            assert.eq(key.algorithm.name, target, label);
            assert.eq(key.extractable, false, label);
            assert.eq([ ...key.usages ].sort(), usages, label);
            assert.eq(await bitsOf(key), expected, `${label}: made of the whole secret`);
        }

        const error = await subtle.deriveKey(params, ours.privateKey, target, true, usages).then(() => null, e => e);

        assert.eq(error?.name, 'SyntaxError', `${label}: never extractable`);
    }
}

// HKDF and PBKDF2 could give any number of bits, so there is no whole secret to take.
for (const name of targets) {
    const params = { name, hash: 'SHA-256', salt: bytes, info: bytes, iterations: 1 };
    const key = await subtle.importKey('raw', bytes, name, false, usages);

    for (const target of targets) {
        const error = await subtle.deriveKey(params, key, target, false, usages).then(() => null, e => e);

        assert.eq(error?.name, 'OperationError', `${name} to ${target}`);
    }
}
