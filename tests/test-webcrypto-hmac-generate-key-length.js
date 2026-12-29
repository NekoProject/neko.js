import assert from 'neko:assert';

// generateKey() gives an HMAC key the requested number of bits, or refuses the length.

const { subtle } = crypto;
const generate = (length, hash = 'SHA-256') => subtle.generateKey({ name: 'HMAC', hash, length }, true, [ 'sign' ]);

for (const [ length, bits ] of [ [ 1, 1 ], [ 8, 8 ], [ 250, 250 ], [ 256, 256 ], [ 257, 257 ], [ 12.5, 12 ], [ '250', 250 ] ]) {
    const key = await generate(length);
    const { byteLength } = await subtle.exportKey('raw', key);

    assert.eq(key.algorithm.length, bits, `${length}: length of the key`);
    assert.eq(byteLength, Math.ceil(bits / 8), `${length}: bytes of the key`);
}

for (const [ hash, bits ] of [ [ 'SHA-1', 512 ], [ 'SHA-256', 512 ], [ 'SHA-384', 1024 ], [ 'SHA-512', 1024 ] ]) {
    const key = await generate(undefined, hash);
    const { byteLength } = await subtle.exportKey('raw', key);

    assert.eq([ key.algorithm.length, byteLength ], [ bits, bits / 8 ], `${hash}: default length`);
}

// The bits that the key has too many are 0. A single random key would often have that by chance.
let spareBits = 0;

for (let i = 0; i < 32; i++) {
    const bytes = new Uint8Array(await subtle.exportKey('raw', await generate(250)));

    spareBits |= bytes[31] & 0b111111;
}

assert.eq(spareBits, 0, '250: the last 6 bits are 0');

for (const length of [ 'abc', NaN, -1, -256, Infinity, 2 ** 32, 2 ** 33, 256n, {} ]) {
    const error = await generate(length).then(() => null, e => e);

    assert.ok(error instanceof TypeError, `${length} is not a length (${error})`);
}

for (const length of [ 0, 0.5, '', null, false ]) {
    const error = await generate(length).then(() => null, e => e);

    assert.eq(error?.name, 'OperationError', `${length} is a length of 0`);
}
