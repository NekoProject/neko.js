import {
    copyKeyUsages, createCryptoKey, CryptoKey, getKeyAlgorithm, getKeyData, hasKeyUsage, isKeyExtractable,
} from './crypto-key.js';
import {
    digestAlgorithms, nativeHmacSign, normalizeHashAlgorithm, toUnsignedLong, clearSpareBits,
    hashBlockSizes, randomBytes, toUint8Array, base64urlEncode, base64urlDecode,
} from './helpers.js';

function hmacCompute(hashName, keyData, data) {
    const typeId = digestAlgorithms[hashName];
    const { promise, resolve, reject } = Promise.withResolvers();

    nativeHmacSign(typeId, keyData, data, (err, result) => {
        if (err) {
            reject(new DOMException(err, 'OperationError'));
        } else {
            resolve(result);
        }
    });

    return promise;
}

export function hmacSign(algorithm, key, data) {
    if (!(key instanceof CryptoKey)) {
        return Promise.reject(new TypeError('key must be a CryptoKey'));
    }

    if (getKeyAlgorithm(key).name !== 'HMAC') {
        return Promise.reject(new DOMException('Key algorithm mismatch', 'InvalidAccessError'));
    }

    if (!hasKeyUsage(key, 'sign')) {
        return Promise.reject(new DOMException('Key does not support the "sign" operation', 'InvalidAccessError'));
    }

    const hashName = getKeyAlgorithm(key).hash.name;
    let bytes;

    try {
        bytes = toUint8Array(data);
    } catch (e) {
        return Promise.reject(e);
    }

    return hmacCompute(hashName, getKeyData(key), bytes).then(result => result.buffer);
}

export function hmacVerify(algorithm, key, signature, data) {
    if (!(key instanceof CryptoKey)) {
        return Promise.reject(new TypeError('key must be a CryptoKey'));
    }

    if (getKeyAlgorithm(key).name !== 'HMAC') {
        return Promise.reject(new DOMException('Key algorithm mismatch', 'InvalidAccessError'));
    }

    if (!hasKeyUsage(key, 'verify')) {
        return Promise.reject(new DOMException('Key does not support the "verify" operation', 'InvalidAccessError'));
    }

    const hashName = getKeyAlgorithm(key).hash.name;
    let sigBytes, dataBytes;

    try {
        sigBytes = toUint8Array(signature);
        dataBytes = toUint8Array(data);
    } catch (e) {
        return Promise.reject(e);
    }

    return hmacCompute(hashName, getKeyData(key), dataBytes).then(result => {
        const computed = new Uint8Array(result.buffer);

        if (computed.byteLength !== sigBytes.byteLength) {
            return false;
        }

        // Constant-time comparison.
        let diff = 0;

        for (let i = 0; i < computed.byteLength; i++) {
            diff |= computed[i] ^ sigBytes[i];
        }

        return diff === 0;
    });
}

export function defaultHmacKeyLength(hashName) {
    return hashBlockSizes[hashName] * 8;
}

// The algorithm for a new key. Its length is in bits, and undefined if the caller gave none.
export function normalizeHmacKeyAlgorithm(algorithm, zeroLengthError = 'DataError') {
    const hash = normalizeHashAlgorithm(algorithm.hash);
    const length = algorithm.length === undefined ? undefined : toUnsignedLong(algorithm.length);

    if (length === 0) {
        throw new DOMException('The length of an HMAC key must not be 0', zeroLengthError);
    }

    return { name: 'HMAC', hash, length };
}

export function hmacGenerateKey(algorithm, extractable, keyUsages) {
    const {
        hash: hashName,
        length = defaultHmacKeyLength(hashName),
    } = normalizeHmacKeyAlgorithm(algorithm, 'OperationError');
    const validUsages = [ 'sign', 'verify' ];

    for (const usage of keyUsages) {
        if (!validUsages.includes(usage)) {
            throw new DOMException(`Invalid key usage: ${usage}`, 'SyntaxError');
        }
    }

    const algo = { name: 'HMAC', hash: { name: hashName }, length };
    const keyData = clearSpareBits(randomBytes(Math.ceil(length / 8)), length);

    return createCryptoKey('secret', extractable, algo, keyUsages, keyData);
}

const hmacJwkAlg = { 'SHA-1': 'HS1', 'SHA-256': 'HS256', 'SHA-384': 'HS384', 'SHA-512': 'HS512' };

export function hmacImportKey(format, keyData, algorithm, extractable, keyUsages) {
    const { hash: hashName, length: requestedLength } = normalizeHmacKeyAlgorithm(algorithm);

    if (format !== 'raw' && format !== 'jwk') {
        throw new DOMException(`Unsupported key format: ${format}`, 'NotSupportedError');
    }

    const validUsages = [ 'sign', 'verify' ];

    for (const usage of keyUsages) {
        if (!validUsages.includes(usage)) {
            throw new DOMException(`Invalid key usage: ${usage}`, 'SyntaxError');
        }
    }

    let rawBytes;

    if (format === 'jwk') {
        if (keyData.kty !== 'oct') {
            throw new DOMException(`Invalid JWK key type: ${keyData.kty}`, 'DataError');
        }

        if (!keyData.k) {
            throw new DOMException('JWK missing "k" field', 'DataError');
        }

        rawBytes = base64urlDecode(keyData.k);
    } else {
        if (ArrayBuffer.isView(keyData)) {
            rawBytes = new Uint8Array(keyData.buffer, keyData.byteOffset, keyData.byteLength).slice();
        } else if (keyData instanceof ArrayBuffer) {
            rawBytes = new Uint8Array(keyData).slice();
        } else {
            throw new TypeError('keyData must be a BufferSource');
        }
    }

    if (rawBytes.byteLength === 0) {
        throw new DOMException('Key data must not be empty', 'DataError');
    }

    const length = requestedLength ?? rawBytes.byteLength * 8;

    if (Math.ceil(length / 8) !== rawBytes.byteLength) {
        throw new DOMException(
            `Key data of ${rawBytes.byteLength} bytes does not match a length of ${length} bits`, 'DataError');
    }

    const algo = { name: 'HMAC', hash: { name: hashName }, length };

    return createCryptoKey('secret', extractable, algo, keyUsages, clearSpareBits(rawBytes, length));
}

export function hmacExportKey(format, key) {
    if (format !== 'raw' && format !== 'jwk') {
        throw new DOMException(`Unsupported export format: ${format}`, 'NotSupportedError');
    }

    if (!isKeyExtractable(key)) {
        throw new DOMException('Key is not extractable', 'InvalidAccessError');
    }

    if (format === 'jwk') {
        return {
            kty: 'oct',
            k: base64urlEncode(getKeyData(key)),
            alg: hmacJwkAlg[getKeyAlgorithm(key).hash.name],
            ext: isKeyExtractable(key),
            key_ops: copyKeyUsages(key),
        };
    }

    return getKeyData(key).slice().buffer;
}
