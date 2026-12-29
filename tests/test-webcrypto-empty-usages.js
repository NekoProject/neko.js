import assert from 'neko:assert';

import { importRsaKeyPair } from './helpers/rsa-keys.js';

// A secret or private key without usages could do nothing, so none is made. A public key may have none.

const { subtle } = crypto;
const bytes = new Uint8Array(32).fill(7);
const hash = 'SHA-256';
const errorName = promise => promise.then(() => 'no error', e => e.name);
const gcm = { name: 'AES-GCM', iv: new Uint8Array(12) };
const wrappingKey = await subtle.importKey('raw', bytes, 'AES-GCM', false, [ 'encrypt', 'unwrapKey' ]);

async function unwrap(format, keyData, algorithm, usages) {
    const plain = format === 'jwk' ? new TextEncoder().encode(JSON.stringify(keyData)) : keyData;
    const wrapped = await subtle.encrypt(gcm, wrappingKey, plain);

    return subtle.unwrapKey(format, wrapped, wrappingKey, gcm, algorithm, false, usages);
}

const hkdf = { name: 'HKDF', hash, salt: bytes, info: bytes };
const hkdfKey = await subtle.importKey('raw', bytes, 'HKDF', false, [ 'deriveKey' ]);
const secretJwk = { kty: 'oct', k: 'BwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwcHBwc' };

for (const name of [ 'HMAC', 'AES-GCM', 'AES-CBC', 'AES-CTR', 'AES-KW', 'HKDF', 'PBKDF2' ]) {
    const algorithm = { name, hash, length: 256 };

    assert.eq(await errorName(subtle.importKey('raw', bytes, algorithm, false, [])), 'SyntaxError', `${name}: raw`);
    assert.eq(await errorName(unwrap('raw', bytes, algorithm, [])), 'SyntaxError', `${name}: unwrapKey`);

    if (name !== 'HKDF' && name !== 'PBKDF2') {
        assert.eq(await errorName(subtle.deriveKey(hkdf, hkdfKey, algorithm, false, [])), 'SyntaxError', `${name}: deriveKey`);
        assert.eq(await errorName(subtle.importKey('jwk', secretJwk, algorithm, false, [])), 'SyntaxError', `${name}: jwk`);
        assert.eq(await errorName(subtle.generateKey(algorithm, false, [])), 'SyntaxError', `${name}: generateKey`);
    }
}

for (const [ algorithm, privateUsage, publicUsage ] of [
    [ { name: 'ECDSA', namedCurve: 'P-256' }, 'sign', 'verify' ],
    [ { name: 'ECDH', namedCurve: 'P-256' }, 'deriveBits' ],
    [ { name: 'Ed25519' }, 'sign', 'verify' ],
    [ { name: 'X25519' }, 'deriveBits' ],
    [ { name: 'RSA-PSS', hash }, 'sign', 'verify' ],
    [ { name: 'RSASSA-PKCS1-v1_5', hash }, 'sign', 'verify' ],
    [ { name: 'RSA-OAEP', hash }, 'decrypt', 'encrypt' ],
]) {
    const { name } = algorithm;
    const isRsa = name.startsWith('RSA');
    const pair = isRsa
        ? await importRsaKeyPair('rsa2048', algorithm, true, [], [ privateUsage ])
        : await subtle.generateKey(algorithm, true, [ privateUsage ]);

    for (const format of [ 'pkcs8', 'jwk' ]) {
        const keyData = await subtle.exportKey(format, pair.privateKey);

        assert.eq(await errorName(subtle.importKey(format, keyData, algorithm, false, [])), 'SyntaxError', `${name}: ${format}`);
        assert.eq(await errorName(unwrap(format, keyData, algorithm, [])), 'SyntaxError', `${name}: unwrapKey ${format}`);
    }

    for (const format of isRsa ? [ 'spki', 'jwk' ] : [ 'spki', 'jwk', 'raw' ]) {
        const keyData = await subtle.exportKey(format, pair.publicKey);

        assert.eq((await subtle.importKey(format, keyData, algorithm, true, [])).usages, [], `${name}: public ${format}`);
    }

    if (!isRsa) {
        assert.eq(pair.publicKey.usages, [], `${name}: generated public key`);
        assert.eq(await errorName(subtle.generateKey(algorithm, false, [])), 'SyntaxError', `${name}: generateKey`);

        // The only usage goes to the public key, which leaves the private key without one.
        if (publicUsage) {
            assert.eq(await errorName(subtle.generateKey(algorithm, false, [ publicUsage ])), 'SyntaxError', `${name}: ${publicUsage}`);
        }
    }
}

const rsa = { name: 'RSA-OAEP', modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash };

assert.eq(await errorName(subtle.generateKey(rsa, false, [ 'encrypt', 'wrapKey' ])), 'SyntaxError', 'RSA-OAEP: generateKey');

// Any other mistake is reported first.
assert.eq(await errorName(subtle.importKey('raw', bytes.subarray(1), 'AES-GCM', false, [])), 'DataError');
assert.eq(await errorName(subtle.generateKey({ name: 'AES-GCM', length: 1 }, false, [])), 'OperationError');
