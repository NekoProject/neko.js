import assert from 'neko:assert';

import { isCopy, sameExport } from './helpers/cryptokey-copy.js';

// The copy of a key is a key that does the same. The key pairs are in the -pair-*.js tests.

const { subtle } = crypto;
const data = new TextEncoder().encode('hello');
const iv = new Uint8Array(16);
const secrets = [
    [ { name: 'AES-CBC', length: 256 }, { name: 'AES-CBC', iv } ],
    [ { name: 'AES-CTR', length: 192 }, { name: 'AES-CTR', counter: iv, length: 64 } ],
    [ { name: 'AES-GCM', length: 128 }, { name: 'AES-GCM', iv } ],
];
const wrapped = await subtle.importKey('raw', iv, 'AES-GCM', true, [ 'encrypt' ]);

for (const extractable of [ true, false ]) {
    for (const [ algorithm, params ] of secrets) {
        const key = await subtle.generateKey(algorithm, extractable, [ 'encrypt', 'decrypt' ]);
        const copy = structuredClone(key);

        isCopy(copy, key, algorithm.name);
        await sameExport('raw', copy, key, algorithm.name);

        const encrypted = await subtle.encrypt(params, copy, data);

        assert.eq(new Uint8Array(await subtle.decrypt(params, key, encrypted)), data, algorithm.name);
    }

    const kw = await subtle.generateKey({ name: 'AES-KW', length: 256 }, extractable, [ 'wrapKey', 'unwrapKey' ]);
    const kwCopy = structuredClone(kw);

    isCopy(kwCopy, kw, 'AES-KW');
    await sameExport('raw', kwCopy, kw, 'AES-KW');
    assert.eq(await subtle.wrapKey('raw', wrapped, kwCopy, 'AES-KW'), await subtle.wrapKey('raw', wrapped, kw, 'AES-KW'));

    const hmac = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-384' }, extractable, [ 'sign', 'verify' ]);
    const hmacCopy = structuredClone(hmac);

    isCopy(hmacCopy, hmac, 'HMAC');
    await sameExport('raw', hmacCopy, hmac, 'HMAC');
    assert.ok(await subtle.verify('HMAC', hmac, await subtle.sign('HMAC', hmacCopy, data), data));
}

// PBKDF2 also takes an empty password.
for (const secret of [ data, new Uint8Array(0) ]) {
    for (const name of [ 'PBKDF2', 'HKDF' ]) {
        const params = { name, hash: 'SHA-256', salt: iv, info: iv, iterations: 2 };
        const key = await subtle.importKey('raw', secret, name, false, [ 'deriveBits', 'deriveKey' ]);
        const copy = structuredClone(key);

        isCopy(copy, key, name);
        assert.eq(await subtle.deriveBits(params, copy, 256), await subtle.deriveBits(params, key, 256), name);
    }
}

// Without usages that allow it, the copy can't do more than the key.
const verifyOnly = await subtle.importKey('raw', iv, { name: 'HMAC', hash: 'SHA-256' }, false, [ 'verify' ]);
const error = await subtle.sign('HMAC', structuredClone(verifyOnly), data).then(() => null, e => e);

assert.eq(error?.name, 'InvalidAccessError');
