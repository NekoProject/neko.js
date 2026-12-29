import assert from 'neko:assert';

const { subtle } = crypto;
const lookalike = {
    type: 'secret',
    extractable: true,
    algorithm: { name: 'HMAC', hash: { name: 'SHA-256' }, length: 256 },
    usages: [ 'sign' ],
};

for (const value of [ undefined, null, 'key', {}, lookalike, Object.create(CryptoKey.prototype) ]) {
    for (const format of [ 'raw', 'jwk' ]) {
        const error = await subtle.exportKey(format, value).then(() => null, e => e);

        assert.ok(error instanceof TypeError, `${format}: ${error}`);
    }
}
