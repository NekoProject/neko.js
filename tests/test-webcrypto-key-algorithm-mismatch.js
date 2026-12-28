import assert from 'neko:assert';

// A key only works with the algorithm it was made for. Otherwise whoever chooses the algorithm, such
// as the sender of a token, could have a public RSA key used as an HMAC secret, or have AES-GCM data
// decrypted without the check that it is unchanged.

const { subtle } = crypto;
const data = new Uint8Array(32).fill(7);

async function refused(promise, message) {
    const error = await promise.then(() => null, e => e);

    assert.eq(error?.name, 'InvalidAccessError', message);
}

for (const name of [ 'RSASSA-PKCS1-v1_5', 'RSA-PSS' ]) {
    const { publicKey, privateKey } = await subtle.generateKey(
        { name, modulusLength: 2048, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' }, true, [ 'sign', 'verify' ]);
    const spki = await subtle.exportKey('spki', publicKey);
    const secret = await subtle.importKey('raw', spki, { name: 'HMAC', hash: 'SHA-256' }, false, [ 'sign', 'verify' ]);
    const forged = await subtle.sign('HMAC', secret, data);

    assert.ok(await subtle.verify('HMAC', secret, forged, data));
    await refused(subtle.verify('HMAC', publicKey, forged, data), `verify: ${name} key as HMAC`);
    await refused(subtle.sign('HMAC', privateKey, data), `sign: ${name} key as HMAC`);
}

const params = {
    'AES-CBC': { name: 'AES-CBC', iv: new Uint8Array(16) },
    'AES-CTR': { name: 'AES-CTR', counter: new Uint8Array(16), length: 32 },
    'AES-GCM': { name: 'AES-GCM', iv: new Uint8Array(12) },
};

for (const name of Object.keys(params)) {
    const key = await subtle.generateKey({ name, length: 256 }, false, [ 'encrypt', 'decrypt' ]);

    for (const [ other, algorithm ] of Object.entries(params)) {
        if (other === name) {
            const encrypted = await subtle.encrypt(algorithm, key, data);

            assert.eq(new Uint8Array(await subtle.decrypt(algorithm, key, encrypted)), data, name);
        } else {
            await refused(subtle.encrypt(algorithm, key, data), `encrypt: ${name} key as ${other}`);
            await refused(subtle.decrypt(algorithm, key, data), `decrypt: ${name} key as ${other}`);
        }
    }
}
