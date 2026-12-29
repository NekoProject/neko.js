import assert from 'neko:assert';

// The length of an HMAC key made by deriveKey() may end within a byte. It is converted as for deriveBits().

const { subtle } = crypto;

for (const algorithm of [ { name: 'ECDH', namedCurve: 'P-256' }, { name: 'X25519' } ]) {
    const { name } = algorithm;
    const ours = await subtle.generateKey(algorithm, false, [ 'deriveBits', 'deriveKey' ]);
    const theirs = await subtle.generateKey(algorithm, false, [ 'deriveBits' ]);
    const params = { name, public: theirs.publicKey };
    const derive = length =>
        subtle.deriveKey(params, ours.privateKey, { name: 'HMAC', hash: 'SHA-256', length }, true, [ 'sign' ]);

    for (const [ length, bits ] of [ [ 7, 7 ], [ 13, 13 ], [ 255, 255 ], [ 256, 256 ], [ 12.5, 12 ], [ '13', 13 ] ]) {
        const key = await derive(length);

        assert.eq(key.algorithm.length, bits, `${name}: ${length}: length of the key`);
        assert.eq(
            new Uint8Array(await subtle.exportKey('raw', key)),
            new Uint8Array(await subtle.deriveBits(params, ours.privateKey, bits)),
            `${name}: ${length}: bytes of the key`
        );
    }

    for (const length of [ -8, -13, NaN, 2 ** 32, 'x' ]) {
        const error = await derive(length).then(() => null, e => e);

        assert.ok(error instanceof TypeError, `${name}: ${length} is out of range (${error})`);
    }

    for (const length of [ 0, null, '' ]) {
        const error = await derive(length).then(() => null, e => e);

        assert.eq(error?.name, 'DataError', `${name}: ${length} is a length of 0`);
    }
}
