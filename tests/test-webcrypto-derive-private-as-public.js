import assert from 'neko:assert';

// Private and public keys of X25519 both have 32 bytes, so a private key given as `public` used to
// result in a secret that the other side can't derive.

const { subtle } = crypto;
const usages = [ 'deriveBits', 'deriveKey' ];

for (const algorithm of [
    { name: 'X25519' },
    { name: 'ECDH', namedCurve: 'P-256' },
    { name: 'ECDH', namedCurve: 'P-384' },
    { name: 'ECDH', namedCurve: 'P-521' },
]) {
    const { name } = algorithm;
    const label = algorithm.namedCurve ?? name;
    const own = await subtle.generateKey(algorithm, false, usages);
    const other = await subtle.generateKey(algorithm, false, usages);

    const operations = {
        'all bits': key => subtle.deriveBits({ name, public: key }, own.privateKey, null),
        '256 bits': key => subtle.deriveBits({ name, public: key }, own.privateKey, 256),
        'no bits': key => subtle.deriveBits({ name, public: key }, own.privateKey, 0),
        'AES key': key => subtle.deriveKey(
            { name, public: key }, own.privateKey, { name: 'AES-GCM', length: 256 }, false, [ 'encrypt' ]),
        'HKDF key': key => subtle.deriveKey({ name, public: key }, own.privateKey, 'HKDF', false, usages),
    };

    for (const [ operation, derive ] of Object.entries(operations)) {
        assert.ok(await derive(other.publicKey), `${label}: ${operation}`);

        for (const { privateKey } of [ other, own ]) {
            const error = await derive(privateKey).then(() => null, e => e);

            assert.eq(error?.name, 'InvalidAccessError', `${label}: ${operation}`);
        }
    }
}
