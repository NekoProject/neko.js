import assert from 'neko:assert';

const { subtle } = crypto;

export function isCopy(copy, key, message) {
    assert.ok(copy instanceof CryptoKey, message);
    assert.ok(copy !== key, message);
    assert.eq(Object.getPrototypeOf(copy), CryptoKey.prototype, message);
    assert.eq(Reflect.ownKeys(copy), [], message);

    for (const name of [ 'type', 'extractable', 'algorithm', 'usages' ]) {
        assert.eq(copy[name], key[name], `${message}: ${name}`);
    }
}

export async function sameExport(format, copy, key, message) {
    if (key.extractable) {
        assert.eq(await subtle.exportKey(format, copy), await subtle.exportKey(format, key), message);
        assert.eq(await subtle.exportKey('jwk', copy), await subtle.exportKey('jwk', key), message);

        return;
    }

    for (const wanted of [ format, 'jwk' ]) {
        const error = await subtle.exportKey(wanted, copy).then(() => null, e => e);

        assert.eq(error?.name, 'InvalidAccessError', `${message}: not extractable as ${wanted}`);
    }
}

/** Copy a pair of keys of the algorithm, and use each copy with the other original. */
export async function checkPairs(algorithm, usages, use) {
    const data = new TextEncoder().encode('hello');

    for (const extractable of [ true, false ]) {
        const { name } = algorithm;
        const pair = await subtle.generateKey(algorithm, extractable, usages);
        const copy = structuredClone(pair);
        const params = { name, ...use };

        isCopy(copy.privateKey, pair.privateKey, `${name} private`);
        isCopy(copy.publicKey, pair.publicKey, `${name} public`);
        await sameExport('pkcs8', copy.privateKey, pair.privateKey, `${name} private`);
        await sameExport('spki', copy.publicKey, pair.publicKey, `${name} public`);

        if (usages.includes('sign')) {
            assert.ok(await subtle.verify(params, pair.publicKey, await subtle.sign(params, copy.privateKey, data), data), name);
            assert.ok(await subtle.verify(params, copy.publicKey, await subtle.sign(params, pair.privateKey, data), data), name);
        } else if (usages.includes('encrypt')) {
            const encrypted = await subtle.encrypt(params, copy.publicKey, data);

            assert.eq(new Uint8Array(await subtle.decrypt(params, copy.privateKey, encrypted)), data, name);
            assert.eq(new Uint8Array(await subtle.decrypt(params, pair.privateKey, encrypted)), data, name);
        } else {
            const expected = await subtle.deriveBits({ name, 'public': pair.publicKey }, pair.privateKey, 256);

            assert.eq(await subtle.deriveBits({ name, 'public': copy.publicKey }, copy.privateKey, 256), expected, name);
        }
    }
}
