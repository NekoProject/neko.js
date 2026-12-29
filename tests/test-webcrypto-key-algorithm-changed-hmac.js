import assert from 'neko:assert';

// `key.algorithm` only shows the program what the key is, as in Node.js. Changing its hash, which is
// not frozen, must not make the key sign with another one.

const { subtle } = crypto;
const data = new Uint8Array(16);

for (const hash of [ 'SHA-1', 'SHA-256', 'SHA-384', 'SHA-512' ]) {
    for (const other of [ 'SHA-1', 'SHA-512', 'none' ]) {
        const key = await subtle.generateKey({ name: 'HMAC', hash }, true, [ 'sign', 'verify' ]);
        const signature = await subtle.sign('HMAC', key, data);

        key.algorithm.hash.name = other;

        const message = `${hash} changed to ${other}`;

        assert.eq(await subtle.sign('HMAC', key, data), signature, message);
        assert.ok(await subtle.verify('HMAC', key, signature, data), message);
        assert.eq((await subtle.exportKey('jwk', key)).alg, `HS${hash.slice(4)}`, message);
    }
}
