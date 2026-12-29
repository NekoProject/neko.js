import assert from 'neko:assert';

// The length for importKey() must fit the bytes of the HMAC key. It may only leave out bits of the last one.

const { subtle } = crypto;
const bytes = new Uint8Array(32).fill(0xff);
const sources = {
    raw: bytes,
    jwk: { kty: 'oct', k: bytes.toBase64({ alphabet: 'base64url', omitPadding: true }) },
};

for (const [ format, source ] of Object.entries(sources)) {
    const importKey = length =>
        subtle.importKey(format, source, { name: 'HMAC', hash: 'SHA-256', length }, true, [ 'sign' ]);

    for (const [ length, bits, last ] of [
        [ undefined, 256, 0xff ],
        [ 256, 256, 0xff ],
        [ '256', 256, 0xff ],
        [ 255, 255, 0xfe ],
        [ 250.5, 250, 0xc0 ],
        [ 249, 249, 0x80 ],
    ]) {
        const key = await importKey(length);
        const expected = bytes.with(31, last);

        assert.eq(key.algorithm.length, bits, `${format}: ${length}: length of the key`);
        assert.eq(new Uint8Array(await subtle.exportKey('raw', key)), expected, `${format}: ${length}: bytes of the key`);

        const same = await subtle.importKey('raw', expected, { name: 'HMAC', hash: 'SHA-256' }, false, [ 'sign' ]);

        assert.eq(
            new Uint8Array(await subtle.sign('HMAC', key, bytes)),
            new Uint8Array(await subtle.sign('HMAC', same, bytes)),
            `${format}: ${length}: signs with these bytes`
        );
    }

    for (const length of [ 0, null, 7, 128, 248, 257, 264, 512 ]) {
        const error = await importKey(length).then(() => null, e => e);

        assert.eq(error?.name, 'DataError', `${format}: ${length} does not fit 32 bytes`);
    }

    for (const length of [ 'abc', -1, -256, 2 ** 32 + 256, 256n ]) {
        const error = await importKey(length).then(() => null, e => e);

        assert.ok(error instanceof TypeError, `${format}: ${length} is not a length (${error})`);
    }
}

assert.ok(bytes.every(byte => byte === 0xff), 'the bytes of the caller are unchanged');
