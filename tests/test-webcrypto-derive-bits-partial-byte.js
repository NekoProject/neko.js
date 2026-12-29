import assert from 'neko:assert';

// ECDH and X25519 take a length that ends within a byte. The bits after it are 0.

const { subtle } = crypto;

for (const [ algorithm, size ] of [
    [ { name: 'ECDH', namedCurve: 'P-256' }, 256 ],
    [ { name: 'ECDH', namedCurve: 'P-384' }, 384 ],
    [ { name: 'ECDH', namedCurve: 'P-521' }, 528 ],
    [ { name: 'X25519' }, 256 ],
]) {
    const label = algorithm.namedCurve ?? algorithm.name;
    const ours = await subtle.generateKey(algorithm, false, [ 'deriveBits' ]);
    const theirs = await subtle.generateKey(algorithm, false, [ 'deriveBits' ]);
    const params = { name: algorithm.name, public: theirs.publicKey };
    const derive = async length => new Uint8Array(await subtle.deriveBits(params, ours.privateKey, length));
    const toBits = bytes => Array.from(bytes, byte => byte.toString(2).padStart(8, '0')).join('');
    const whole = toBits(await derive(size));

    assert.eq(whole.length, size, `${label}: whole secret`);

    for (const length of [ 1, 2, 3, 4, 5, 6, 7, 9, 100, 127, size - 11, size - 7, size - 1 ]) {
        const expected = whole.slice(0, length).padEnd(Math.ceil(length / 8) * 8, '0');

        assert.eq(toBits(await derive(length)), expected, `${label}: ${length} bits`);
    }

    assert.eq(toBits(await derive(size)), whole, `${label}: the same whole secret afterwards`);

    for (const length of [ size + 1, size + 7, size + 8 ]) {
        const error = await derive(length).then(() => null, e => e);

        assert.eq(error?.name, 'OperationError', `${label}: ${length} bits are more than there are`);
    }
}
