import assert from 'neko:assert';

// A signature consists of r and s, each as long as the order of the curve. Any other length is invalid,
// also when the additional bytes follow a valid signature.

const { subtle } = crypto;
const data = new TextEncoder().encode('data');

for (const [ namedCurve, size ] of [ [ 'P-256', 64 ], [ 'P-384', 96 ], [ 'P-521', 132 ] ]) {
    const algorithm = { name: 'ECDSA', namedCurve, hash: 'SHA-256' };
    const { publicKey, privateKey } = await subtle.generateKey(algorithm, false, [ 'sign', 'verify' ]);
    const signature = new Uint8Array(await subtle.sign(algorithm, privateKey, data));

    assert.eq(signature.length, size, `${namedCurve}: length of a signature`);
    assert.eq(await subtle.verify(algorithm, publicKey, signature, data), true, `${namedCurve}: valid signature`);

    for (const length of [ 0, 1, size / 2, size - 1, size + 1, 2 * size ]) {
        const resized = new Uint8Array(length);

        resized.set(signature.subarray(0, length));
        assert.eq(await subtle.verify(algorithm, publicKey, resized, data), false,
            `${namedCurve}: signature of ${length} bytes`);
    }
}
