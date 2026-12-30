import assert from 'neko:assert';

const { subtle } = crypto;
const data = new Uint8Array(32).fill(7);
const gcm = { name: 'AES-GCM', iv: new Uint8Array(12) };
const key = await subtle.importKey('raw', data, 'AES-GCM', true, [ 'encrypt', 'wrapKey', 'unwrapKey' ]);
const lookalike = {
    type: 'secret',
    extractable: true,
    algorithm: { name: 'AES-GCM', length: 256 },
    usages: [ 'encrypt', 'wrapKey', 'unwrapKey' ],
};

for (const value of [ undefined, null, 'key', {}, lookalike, Object.create(CryptoKey.prototype) ]) {
    for (const [ name, attempt ] of Object.entries({
        key: () => subtle.wrapKey('raw', value, key, gcm),
        wrappingKey: () => subtle.wrapKey('raw', key, value, gcm),
        unwrappingKey: () => subtle.unwrapKey('raw', data, value, gcm, 'AES-GCM', true, [ 'encrypt' ]),
    })) {
        const error = await attempt().then(() => null, e => e);

        assert.ok(error instanceof TypeError, `${name}: ${error}`);
    }
}
