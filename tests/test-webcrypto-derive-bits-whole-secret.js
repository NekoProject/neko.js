import assert from 'neko:assert';

// ECDH and X25519 give the whole secret for a length of null, which is also the default. It is not an
// empty one: a key made of that would be no secret.

const { subtle } = crypto;

for (const [ algorithm, size ] of [
    [ { name: 'ECDH', namedCurve: 'P-256' }, 32 ],
    [ { name: 'ECDH', namedCurve: 'P-384' }, 48 ],
    [ { name: 'ECDH', namedCurve: 'P-521' }, 66 ],
    [ { name: 'X25519' }, 32 ],
]) {
    const label = algorithm.namedCurve ?? algorithm.name;
    const ours = await subtle.generateKey(algorithm, false, [ 'deriveBits' ]);
    const theirs = await subtle.generateKey(algorithm, false, [ 'deriveBits' ]);
    const params = { name: algorithm.name, public: theirs.publicKey };
    const derive = async (...length) => new Uint8Array(await subtle.deriveBits(params, ours.privateKey, ...length));
    const whole = await derive(size * 8);

    assert.eq(whole.length, size, `${label}: all bits`);
    assert.eq(await derive(null), whole, `${label}: null`);
    assert.eq(await derive(undefined), whole, `${label}: undefined`);
    assert.eq(await derive(), whole, `${label}: no length`);
    assert.eq(await derive(128), whole.subarray(0, 16), `${label}: 128 bits`);
    assert.eq(await derive('128'), whole.subarray(0, 16), `${label}: a string`);
    assert.eq((await derive(0)).length, 0, `${label}: 0`);

    for (const length of [ -8, NaN, Infinity, 2 ** 32, {} ]) {
        const error = await derive(length).then(() => null, e => e);

        assert.ok(error instanceof TypeError, `${label}: ${length} is out of range (${error})`);
    }
}
