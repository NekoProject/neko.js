import {
    copyKeyUsages, createCryptoKey, CryptoKey, getKeyAlgorithm, getKeyData, getKeyType, hasKeyUsage, isKeyExtractable,
} from './crypto-key.js';
import {
    curveAlgorithms,
    curveIdToName,
    digestAlgorithms,
    nativeEcGenerateKey,
    nativeEcdsaSign,
    nativeEcdsaVerify,
    nativeEcdhDeriveBits,
    nativeEcParseKey,
    nativeEcKeyToDer,
    nativeEcGetPublicKey,
    normalizeCurve,
    normalizeHashAlgorithm,
    toUint8Array,
    base64urlEncode,
    base64urlDecode,
    leadingBits,
} from './helpers.js';

const curveByteSizes = { 'P-256': 32, 'P-384': 48, 'P-521': 66 };

const validEcdsaUsages = [ 'sign', 'verify' ];
const validEcdhUsages = [ 'deriveBits', 'deriveKey' ];

export function ecGenerateKey(algorithm, extractable, keyUsages) {
    const algoName = typeof algorithm === 'string' ? algorithm : algorithm?.name;
    const namedCurve = normalizeCurve(algorithm.namedCurve);
    const curveId = curveAlgorithms[namedCurve];
    const validUsages = algoName === 'ECDSA' ? validEcdsaUsages : validEcdhUsages;

    for (const usage of keyUsages) {
        if (!validUsages.includes(usage)) {
            return Promise.reject(new DOMException(`Invalid key usage: ${usage}`, 'SyntaxError'));
        }
    }

    const { promise, resolve, reject } = Promise.withResolvers();

    nativeEcGenerateKey(curveId, (err, privKeyBytes, pubKeyBytes) => {
        if (err) {
            reject(new DOMException(err, 'OperationError'));

            return;
        }

        const algo = { name: algoName, namedCurve };
        let privUsages, pubUsages;

        if (algoName === 'ECDSA') {
            privUsages = keyUsages.filter(u => u === 'sign');
            pubUsages = keyUsages.filter(u => u === 'verify');
        } else {
            privUsages = keyUsages.filter(u => validEcdhUsages.includes(u));
            pubUsages = [];
        }

        const privateKey = createCryptoKey('private', extractable, algo, privUsages, privKeyBytes);
        const publicKey = createCryptoKey('public', true, algo, pubUsages, pubKeyBytes);

        resolve({ publicKey, privateKey });
    });

    return promise;
}

export function ecdsaSign(algorithm, key, data) {
    if (!(key instanceof CryptoKey)) {
        return Promise.reject(new TypeError('key must be a CryptoKey'));
    }

    if (getKeyType(key) !== 'private') {
        return Promise.reject(new DOMException('Key must be a private key', 'InvalidAccessError'));
    }

    if (getKeyAlgorithm(key).name !== 'ECDSA') {
        return Promise.reject(new DOMException('Key algorithm mismatch', 'InvalidAccessError'));
    }

    if (!hasKeyUsage(key, 'sign')) {
        return Promise.reject(new DOMException('Key does not support the "sign" operation', 'InvalidAccessError'));
    }

    let hashName, bytes;

    try {
        hashName = normalizeHashAlgorithm(algorithm.hash);
        bytes = toUint8Array(data);
    } catch (e) {
        return Promise.reject(e);
    }

    const curveId = curveAlgorithms[getKeyAlgorithm(key).namedCurve];
    const hashTypeId = digestAlgorithms[hashName];
    const { promise, resolve, reject } = Promise.withResolvers();

    nativeEcdsaSign(curveId, hashTypeId, getKeyData(key), bytes, (err, result) => {
        if (err) {
            reject(new DOMException(err, 'OperationError'));
        } else {
            resolve(result.buffer);
        }
    });

    return promise;
}

export function ecdsaVerify(algorithm, key, signature, data) {
    if (!(key instanceof CryptoKey)) {
        return Promise.reject(new TypeError('key must be a CryptoKey'));
    }

    if (getKeyType(key) !== 'public') {
        return Promise.reject(new DOMException('Key must be a public key', 'InvalidAccessError'));
    }

    if (getKeyAlgorithm(key).name !== 'ECDSA') {
        return Promise.reject(new DOMException('Key algorithm mismatch', 'InvalidAccessError'));
    }

    if (!hasKeyUsage(key, 'verify')) {
        return Promise.reject(new DOMException('Key does not support the "verify" operation', 'InvalidAccessError'));
    }

    let hashName, sigBytes, dataBytes;

    try {
        hashName = normalizeHashAlgorithm(algorithm.hash);
        sigBytes = toUint8Array(signature);
        dataBytes = toUint8Array(data);
    } catch (e) {
        return Promise.reject(e);
    }

    const curveId = curveAlgorithms[getKeyAlgorithm(key).namedCurve];
    const hashTypeId = digestAlgorithms[hashName];
    const { promise, resolve, reject } = Promise.withResolvers();

    nativeEcdsaVerify(curveId, hashTypeId, getKeyData(key), sigBytes, dataBytes, (err, result) => {
        if (err) {
            reject(new DOMException(err, 'OperationError'));
        } else {
            resolve(result);
        }
    });

    return promise;
}

export function ecdhDeriveBits(algorithm, baseKey, length, requiredUsage = 'deriveBits') {
    if (!(baseKey instanceof CryptoKey)) {
        return Promise.reject(new TypeError('baseKey must be a CryptoKey'));
    }

    if (getKeyType(baseKey) !== 'private') {
        return Promise.reject(new DOMException('Key must be a private key', 'InvalidAccessError'));
    }

    if (getKeyAlgorithm(baseKey).name !== 'ECDH') {
        return Promise.reject(new DOMException('Key algorithm mismatch', 'InvalidAccessError'));
    }

    if (!hasKeyUsage(baseKey, requiredUsage)) {
        return Promise.reject(
            new DOMException(`Key does not support the "${requiredUsage}" operation`, 'InvalidAccessError'));
    }

    const pubKey = algorithm.public;

    if (!(pubKey instanceof CryptoKey)) {
        return Promise.reject(new TypeError('algorithm.public must be a CryptoKey'));
    }

    if (getKeyType(pubKey) !== 'public') {
        return Promise.reject(new DOMException('algorithm.public must be a public key', 'InvalidAccessError'));
    }

    if (getKeyAlgorithm(pubKey).name !== 'ECDH') {
        return Promise.reject(new DOMException('Public key algorithm mismatch', 'InvalidAccessError'));
    }

    if (getKeyAlgorithm(pubKey).namedCurve !== getKeyAlgorithm(baseKey).namedCurve) {
        return Promise.reject(new DOMException('Curve mismatch between keys', 'InvalidAccessError'));
    }

    if (length === 0) {
        return Promise.resolve(new ArrayBuffer(0));
    }

    const namedCurve = getKeyAlgorithm(baseKey).namedCurve;
    const maxBits = curveByteSizes[namedCurve] * 8;

    if (length !== null && length > maxBits) {
        return Promise.reject(new DOMException(`length exceeds curve size (${maxBits} bits)`, 'OperationError'));
    }

    const curveId = curveAlgorithms[namedCurve];
    const { promise, resolve, reject } = Promise.withResolvers();

    nativeEcdhDeriveBits(curveId, getKeyData(baseKey), getKeyData(pubKey), (err, result) => {
        if (err) {
            reject(new DOMException(err, 'OperationError'));
        } else {
            resolve(leadingBits(result, length));
        }
    });

    return promise;
}

export function ecImportKey(format, keyData, algorithm, extractable, keyUsages) {
    const algoName = typeof algorithm === 'string' ? algorithm : algorithm?.name;
    const namedCurve = normalizeCurve(algorithm.namedCurve);

    if (format === 'jwk') {
        if (keyData.kty !== 'EC') {
            throw new DOMException(`Invalid JWK key type: ${keyData.kty}`, 'DataError');
        }

        if (keyData.crv !== namedCurve) {
            throw new DOMException(`JWK curve ${keyData.crv} does not match ${namedCurve}`, 'DataError');
        }

        const size = curveByteSizes[namedCurve];
        const x = base64urlDecode(keyData.x);
        const y = base64urlDecode(keyData.y);

        if (x.byteLength !== size || y.byteLength !== size) {
            throw new DOMException('Invalid EC JWK coordinate size', 'DataError');
        }

        if (keyData.d) {
            const d = base64urlDecode(keyData.d);
            const validUsages = algoName === 'ECDSA' ? [ 'sign' ] : [ 'deriveBits', 'deriveKey' ];

            for (const usage of keyUsages) {
                if (!validUsages.includes(usage)) {
                    throw new DOMException(`Invalid key usage for EC private key: ${usage}`, 'SyntaxError');
                }
            }

            return createCryptoKey('private', extractable, { name: algoName, namedCurve }, keyUsages, d);
        }

        const validUsages = algoName === 'ECDSA' ? [ 'verify' ] : [];

        for (const usage of keyUsages) {
            if (!validUsages.includes(usage)) {
                throw new DOMException(`Invalid key usage for EC public key: ${usage}`, 'SyntaxError');
            }
        }

        const pubBytes = new Uint8Array(1 + 2 * size);

        pubBytes[0] = 0x04;
        pubBytes.set(x, 1);
        pubBytes.set(y, 1 + size);

        return createCryptoKey('public', extractable, { name: algoName, namedCurve }, keyUsages, pubBytes);
    }

    let rawBytes;

    if (ArrayBuffer.isView(keyData)) {
        rawBytes = new Uint8Array(keyData.buffer, keyData.byteOffset, keyData.byteLength).slice();
    } else if (keyData instanceof ArrayBuffer) {
        rawBytes = new Uint8Array(keyData).slice();
    } else {
        throw new TypeError('keyData must be a BufferSource');
    }

    if (format === 'raw') {
        const expectedLen = 1 + 2 * curveByteSizes[namedCurve];
        const validUsages = algoName === 'ECDSA' ? [ 'verify' ] : [];

        for (const usage of keyUsages) {
            if (!validUsages.includes(usage)) {
                throw new DOMException(`Invalid key usage for raw public key: ${usage}`, 'SyntaxError');
            }
        }

        if (rawBytes.byteLength !== expectedLen) {
            throw new DOMException(
                `Invalid key data length: expected ${expectedLen} bytes, got ${rawBytes.byteLength}`, 'DataError');
        }

        if (rawBytes[0] !== 0x04) {
            throw new DOMException('Invalid uncompressed point format', 'DataError');
        }

        return createCryptoKey('public', extractable, { name: algoName, namedCurve }, keyUsages, rawBytes);
    }

    if (format === 'spki') {
        const validUsages = algoName === 'ECDSA' ? [ 'verify' ] : [];

        for (const usage of keyUsages) {
            if (!validUsages.includes(usage)) {
                throw new DOMException(`Invalid key usage for spki public key: ${usage}`, 'SyntaxError');
            }
        }

        const parsed = nativeEcParseKey(rawBytes, false);
        const parsedCurve = curveIdToName[parsed.curve];

        if (parsedCurve !== namedCurve) {
            throw new DOMException(`Key curve ${parsedCurve} does not match ${namedCurve}`, 'DataError');
        }

        return createCryptoKey('public', extractable, { name: algoName, namedCurve }, keyUsages, parsed.keyData);
    }

    if (format === 'pkcs8') {
        const validUsages = algoName === 'ECDSA' ? [ 'sign' ] : [ 'deriveBits', 'deriveKey' ];

        for (const usage of keyUsages) {
            if (!validUsages.includes(usage)) {
                throw new DOMException(`Invalid key usage for pkcs8 private key: ${usage}`, 'SyntaxError');
            }
        }

        const parsed = nativeEcParseKey(rawBytes, true);
        const parsedCurve = curveIdToName[parsed.curve];

        if (parsedCurve !== namedCurve) {
            throw new DOMException(`Key curve ${parsedCurve} does not match ${namedCurve}`, 'DataError');
        }

        return createCryptoKey('private', extractable, { name: algoName, namedCurve }, keyUsages, parsed.keyData);
    }

    throw new DOMException(`Unsupported key format: ${format}`, 'NotSupportedError');
}

export function ecExportKey(format, key) {
    if (!isKeyExtractable(key)) {
        throw new DOMException('Key is not extractable', 'InvalidAccessError');
    }

    if (format === 'raw') {
        if (getKeyType(key) === 'private') {
            throw new DOMException('Cannot export private key in raw format', 'InvalidAccessError');
        }

        return getKeyData(key).slice().buffer;
    }

    if (format === 'spki') {
        if (getKeyType(key) !== 'public') {
            throw new DOMException('Cannot export private key as spki', 'InvalidAccessError');
        }

        const curveId = curveAlgorithms[getKeyAlgorithm(key).namedCurve];
        const der = nativeEcKeyToDer(getKeyData(key), curveId, false);

        return der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength);
    }

    if (format === 'pkcs8') {
        if (getKeyType(key) !== 'private') {
            throw new DOMException('Cannot export public key as pkcs8', 'InvalidAccessError');
        }

        const curveId = curveAlgorithms[getKeyAlgorithm(key).namedCurve];
        const der = nativeEcKeyToDer(getKeyData(key), curveId, true);

        return der.buffer.slice(der.byteOffset, der.byteOffset + der.byteLength);
    }

    if (format === 'jwk') {
        const namedCurve = getKeyAlgorithm(key).namedCurve;
        const size = curveByteSizes[namedCurve];
        const curveId = curveAlgorithms[namedCurve];
        let pubBytes;

        if (getKeyType(key) === 'private') {
            pubBytes = nativeEcGetPublicKey(getKeyData(key), curveId);
        } else {
            pubBytes = getKeyData(key);
        }

        const x = base64urlEncode(pubBytes.slice(1, 1 + size));
        const y = base64urlEncode(pubBytes.slice(1 + size));

        const jwk = {
            kty: 'EC',
            crv: namedCurve,
            x,
            y,
            ext: isKeyExtractable(key),
            key_ops: copyKeyUsages(key),
        };

        if (getKeyType(key) === 'private') {
            jwk.d = base64urlEncode(getKeyData(key));
        }

        return jwk;
    }

    throw new DOMException(`Unsupported export format: ${format}`, 'NotSupportedError');
}
