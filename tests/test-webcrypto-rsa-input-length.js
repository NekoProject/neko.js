import assert from 'neko:assert';

import { importRsaKeyPair } from './helpers/rsa-keys.js';

// A signature or ciphertext must be as long as the modulus. Each wrong length is tried right after the
// valid input, whose bytes may still be in the memory behind a shorter one.

const { subtle } = crypto;
const size = 256;
const wrongLengths = [ 0, 1, size - 1, size + 1, 2 * size ];
const data = new TextEncoder().encode('data');

function resize(bytes, length) {
    if (length < bytes.length) {
        return bytes.subarray(0, length);
    }

    const resized = new Uint8Array(length);

    resized.set(bytes);

    return resized;
}

for (const algorithm of [
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    { name: 'RSA-PSS', hash: 'SHA-256', saltLength: 32 },
]) {
    const { name } = algorithm;
    const { publicKey, privateKey } = await importRsaKeyPair('rsa2048', algorithm, false, [ 'verify' ], [ 'sign' ]);
    const signature = new Uint8Array(await subtle.sign(algorithm, privateKey, data));

    for (const length of wrongLengths) {
        assert.eq(await subtle.verify(algorithm, publicKey, signature, data), true, `${name}: valid signature`);
        assert.eq(await subtle.verify(algorithm, publicKey, resize(signature, length), data), false,
            `${name}: signature of ${length} bytes`);
    }
}

async function rejects(promise, message) {
    const error = await promise.then(() => null, e => e);

    assert.eq(error?.name, 'OperationError', message);
}

const oaep = { name: 'RSA-OAEP', hash: 'SHA-256' };
const { publicKey, privateKey } = await importRsaKeyPair(
    'rsa2048', oaep, false, [ 'encrypt', 'wrapKey' ], [ 'decrypt', 'unwrapKey' ]);
const ciphertext = new Uint8Array(await subtle.encrypt(oaep, publicKey, data));
const aesKey = await subtle.generateKey({ name: 'AES-GCM', length: 128 }, true, [ 'encrypt' ]);
const wrappedKey = new Uint8Array(await subtle.wrapKey('raw', aesKey, publicKey, oaep));
const unwrap = wrapped => subtle.unwrapKey('raw', wrapped, privateKey, oaep, 'AES-GCM', true, [ 'encrypt' ]);

for (const length of wrongLengths) {
    assert.eq(new Uint8Array(await subtle.decrypt(oaep, privateKey, ciphertext)), data, 'valid ciphertext');
    await rejects(subtle.decrypt(oaep, privateKey, resize(ciphertext, length)), `ciphertext of ${length} bytes`);

    assert.eq((await unwrap(wrappedKey)).type, 'secret', 'valid wrapped key');
    await rejects(unwrap(resize(wrappedKey, length)), `wrapped key of ${length} bytes`);
}
