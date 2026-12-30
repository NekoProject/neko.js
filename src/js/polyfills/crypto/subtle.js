import { aesEncrypt, aesDecrypt, aesGenerateKey, aesImportKey, aesExportKey, aesKwWrap, aesKwUnwrap } from './aes.js';
import { copyKeyUsages, getKeyAlgorithm, getKeyType, hasKeyUsage, isKeyExtractable } from './crypto-key.js';
import { digest } from './digest.js';
import { ecGenerateKey, ecdsaSign, ecdsaVerify, ecdhDeriveBits, ecImportKey, ecExportKey } from './ec.js';
import { ed25519GenerateKey, ed25519Sign, ed25519Verify, ed25519ImportKey, ed25519ExportKey } from './ed.js';
import { copyBufferSource, isBufferSource, toUnsignedLong } from './helpers.js';
import {
    hmacSign, hmacVerify, hmacGenerateKey, hmacImportKey, hmacExportKey,
    normalizeHmacKeyAlgorithm, defaultHmacKeyLength,
} from './hmac.js';
import { kdfImportKey, pbkdf2DeriveBits, hkdfDeriveBits } from './kdf.js';
import {
    rsaGenerateKey, rsaOaepEncrypt, rsaOaepDecrypt,
    rsaSign, rsaVerify, rsaImportKey, rsaExportKey,
} from './rsa.js';
import { x25519GenerateKey, x25519DeriveBits, x25519ImportKey, x25519ExportKey } from './x25519.js';

// The parameters of each algorithm, over all operations.
const algorithmParams = {
    'AES-CBC': [ 'iv', 'length' ],
    'AES-CTR': [ 'counter', 'length' ],
    'AES-GCM': [ 'iv', 'additionalData', 'tagLength', 'length' ],
    'AES-KW': [ 'length' ],
    'RSA-OAEP': [ 'label', 'modulusLength', 'publicExponent', 'hash' ],
    'RSASSA-PKCS1-v1_5': [ 'modulusLength', 'publicExponent', 'hash' ],
    'RSA-PSS': [ 'saltLength', 'modulusLength', 'publicExponent', 'hash' ],
    'HMAC': [ 'hash', 'length' ],
    'ECDSA': [ 'hash', 'namedCurve' ],
    'ECDH': [ 'public', 'namedCurve' ],
    'Ed25519': [],
    'X25519': [ 'public' ],
    'PBKDF2': [ 'hash', 'salt', 'iterations' ],
    'HKDF': [ 'hash', 'salt', 'info' ],
    'SHA-1': [],
    'SHA-256': [],
    'SHA-384': [],
    'SHA-512': [],
};
const canonicalNameMap = new Map(Object.keys(algorithmParams).map(n => [ n.toUpperCase(), n ]));

// The methods finish after they have returned, and by then callers may have moved
// on: bumped the iv for the next message, or put other bytes in the buffer. So
// each works on copies made while it is being called, this one and those of
// copyBufferSource(), and never holds on to an object of the caller's.
function normalizeAlgorithm(algorithm) {
    const params = typeof algorithm === 'string' ? { name: algorithm } : algorithm;
    const rawName = String(params?.name);
    const name = canonicalNameMap.get(rawName.toUpperCase());

    if (!name) {
        return { name: rawName };
    }

    const normalized = { name };

    for (const param of algorithmParams[name]) {
        const value = params[param];

        if (value === undefined) {
            continue;
        }

        if (param === 'hash') {
            normalized.hash = value?.name ?? value;
        } else {
            normalized[param] = isBufferSource(value) ? copyBufferSource(value) : value;
        }
    }

    return normalized;
}

// `unsigned long?`, where a number out of range is an error, as in Node.
function normalizeLength(length) {
    return length === undefined || length === null ? null : toUnsignedLong(length);
}

// In the order in which `key.usages` lists them.
const recognizedUsages = [
    'encrypt', 'decrypt', 'sign', 'verify', 'deriveKey', 'deriveBits', 'wrapKey', 'unwrapKey',
];

function normalizeUsages(usages) {
    const given = [ ...usages ].map(String);

    for (const usage of given) {
        if (!recognizedUsages.includes(usage)) {
            throw new TypeError(`Unrecognized key usage: ${usage}`);
        }
    }

    return recognizedUsages.filter(usage => given.includes(usage));
}

// The standard checks this last, so that any other mistake is the one reported.
function requireUsages(key) {
    if (getKeyType(key) !== 'public' && copyKeyUsages(key).length === 0) {
        throw new DOMException(`Usages cannot be empty for a ${getKeyType(key)} key`, 'SyntaxError');
    }
}

const kCtor = Symbol('kCtor');

export class SubtleCrypto {
    constructor(token) {
        if (token !== kCtor) {
            throw new TypeError('Illegal constructor');
        }
    }

    async digest(algorithm, data) {
        return digest(normalizeAlgorithm(algorithm), copyBufferSource(data));
    }

    async encrypt(algorithm, key, data) {
        algorithm = normalizeAlgorithm(algorithm);
        data = copyBufferSource(data);

        switch (algorithm.name) {
            case 'AES-CBC':
            case 'AES-CTR':
            case 'AES-GCM':
                return aesEncrypt(algorithm, key, data);
            case 'RSA-OAEP':
                return rsaOaepEncrypt(algorithm, key, data);
            default:
                throw new DOMException(`Unrecognized algorithm name: ${algorithm.name}`, 'NotSupportedError');
        }
    }

    async decrypt(algorithm, key, data) {
        algorithm = normalizeAlgorithm(algorithm);
        data = copyBufferSource(data);

        switch (algorithm.name) {
            case 'AES-CBC':
            case 'AES-CTR':
            case 'AES-GCM':
                return aesDecrypt(algorithm, key, data);
            case 'RSA-OAEP':
                return rsaOaepDecrypt(algorithm, key, data);
            default:
                throw new DOMException(`Unrecognized algorithm name: ${algorithm.name}`, 'NotSupportedError');
        }
    }

    async sign(algorithm, key, data) {
        algorithm = normalizeAlgorithm(algorithm);
        data = copyBufferSource(data);

        switch (algorithm.name) {
            case 'HMAC':
                return hmacSign(algorithm, key, data);
            case 'ECDSA':
                return ecdsaSign(algorithm, key, data);
            case 'Ed25519':
                return ed25519Sign(algorithm, key, data);
            case 'RSA-PSS':
            case 'RSASSA-PKCS1-v1_5':
                return rsaSign(algorithm, key, data);
            default:
                throw new DOMException(`Unrecognized algorithm name: ${algorithm.name}`, 'NotSupportedError');
        }
    }

    async verify(algorithm, key, signature, data) {
        algorithm = normalizeAlgorithm(algorithm);
        signature = copyBufferSource(signature);
        data = copyBufferSource(data);

        switch (algorithm.name) {
            case 'HMAC':
                return hmacVerify(algorithm, key, signature, data);
            case 'ECDSA':
                return ecdsaVerify(algorithm, key, signature, data);
            case 'Ed25519':
                return ed25519Verify(algorithm, key, signature, data);
            case 'RSA-PSS':
            case 'RSASSA-PKCS1-v1_5':
                return rsaVerify(algorithm, key, signature, data);
            default:
                throw new DOMException(`Unrecognized algorithm name: ${algorithm.name}`, 'NotSupportedError');
        }
    }

    async deriveBits(algorithm, baseKey, length) {
        algorithm = normalizeAlgorithm(algorithm);
        length = normalizeLength(length);

        switch (algorithm.name) {
            case 'PBKDF2':
                return pbkdf2DeriveBits(algorithm, baseKey, length);
            case 'HKDF':
                return hkdfDeriveBits(algorithm, baseKey, length);
            case 'ECDH':
                return ecdhDeriveBits(algorithm, baseKey, length);
            case 'X25519':
                return x25519DeriveBits(algorithm, baseKey, length);
            default:
                throw new DOMException(`Unrecognized algorithm name: ${algorithm.name}`, 'NotSupportedError');
        }
    }

    async deriveKey(algorithm, baseKey, derivedKeyType, extractable, keyUsages) {
        algorithm = normalizeAlgorithm(algorithm);
        derivedKeyType = normalizeAlgorithm(derivedKeyType);
        keyUsages = normalizeUsages(keyUsages);

        let length;

        switch (derivedKeyType.name) {
            case 'AES-CBC':
            case 'AES-CTR':
            case 'AES-GCM':
            case 'AES-KW':
                length = normalizeLength(derivedKeyType.length);

                if (length !== 128 && length !== 192 && length !== 256) {
                    throw new DOMException(`Invalid AES key length: ${derivedKeyType.length}`, 'OperationError');
                }

                break;

            case 'HMAC':
                derivedKeyType = normalizeHmacKeyAlgorithm(derivedKeyType);
                derivedKeyType.length ??= defaultHmacKeyLength(derivedKeyType.hash);
                length = derivedKeyType.length;
                break;

            // Any secret is a key for these, so they take all of it.
            case 'HKDF':
            case 'PBKDF2':
                length = null;
                break;

            default:
                throw new DOMException(`Unrecognized derived key type: ${derivedKeyType.name}`, 'NotSupportedError');
        }

        let bits;

        switch (algorithm.name) {
            case 'PBKDF2':
                bits = await pbkdf2DeriveBits(algorithm, baseKey, length, 'deriveKey');
                break;
            case 'HKDF':
                bits = await hkdfDeriveBits(algorithm, baseKey, length, 'deriveKey');
                break;
            case 'ECDH':
                bits = await ecdhDeriveBits(algorithm, baseKey, length, 'deriveKey');
                break;
            case 'X25519':
                bits = await x25519DeriveBits(algorithm, baseKey, length, 'deriveKey');
                break;
            default:
                throw new DOMException(`Unrecognized algorithm name: ${algorithm.name}`, 'NotSupportedError');
        }

        return this.importKey('raw', bits, derivedKeyType, extractable, keyUsages);
    }

    async generateKey(algorithm, extractable, keyUsages) {
        algorithm = normalizeAlgorithm(algorithm);
        keyUsages = normalizeUsages(keyUsages);

        let result;

        switch (algorithm.name) {
            case 'HMAC':
                result = await hmacGenerateKey(algorithm, extractable, keyUsages);
                break;
            case 'AES-CBC':
            case 'AES-CTR':
            case 'AES-GCM':
            case 'AES-KW':
                result = await aesGenerateKey(algorithm, extractable, keyUsages);
                break;
            case 'ECDSA':
            case 'ECDH':
                result = await ecGenerateKey(algorithm, extractable, keyUsages);
                break;
            case 'Ed25519':
                result = await ed25519GenerateKey(algorithm, extractable, keyUsages);
                break;
            case 'X25519':
                result = await x25519GenerateKey(algorithm, extractable, keyUsages);
                break;
            case 'RSA-OAEP':
            case 'RSA-PSS':
            case 'RSASSA-PKCS1-v1_5':
                result = await rsaGenerateKey(algorithm, extractable, keyUsages);
                break;
            default:
                throw new DOMException(`Unrecognized algorithm name: ${algorithm.name}`, 'NotSupportedError');
        }

        requireUsages(result.privateKey ?? result);

        return result;
    }

    async importKey(format, keyData, algorithm, extractable, keyUsages) {
        algorithm = normalizeAlgorithm(algorithm);
        keyUsages = normalizeUsages(keyUsages);

        let key;

        switch (algorithm.name) {
            case 'HMAC':
                key = hmacImportKey(format, keyData, algorithm, extractable, keyUsages);
                break;
            case 'AES-CBC':
            case 'AES-CTR':
            case 'AES-GCM':
            case 'AES-KW':
                key = aesImportKey(format, keyData, algorithm, extractable, keyUsages);
                break;
            case 'PBKDF2':
            case 'HKDF':
                key = kdfImportKey(format, keyData, algorithm, extractable, keyUsages);
                break;
            case 'ECDSA':
            case 'ECDH':
                key = ecImportKey(format, keyData, algorithm, extractable, keyUsages);
                break;
            case 'Ed25519':
                key = ed25519ImportKey(format, keyData, algorithm, extractable, keyUsages);
                break;
            case 'X25519':
                key = x25519ImportKey(format, keyData, algorithm, extractable, keyUsages);
                break;
            case 'RSA-OAEP':
            case 'RSA-PSS':
            case 'RSASSA-PKCS1-v1_5':
                key = rsaImportKey(format, keyData, algorithm, extractable, keyUsages);
                break;
            default:
                throw new DOMException(`Unrecognized algorithm name: ${algorithm.name}`, 'NotSupportedError');
        }

        requireUsages(key);

        return key;
    }

    async wrapKey(format, key, wrappingKey, wrapAlgorithm) {
        wrapAlgorithm = normalizeAlgorithm(wrapAlgorithm);

        if (!hasKeyUsage(wrappingKey, 'wrapKey')) {
            throw new DOMException('Key does not support the "wrapKey" operation', 'InvalidAccessError');
        }

        if (!isKeyExtractable(key)) {
            throw new DOMException('Key is not extractable', 'InvalidAccessError');
        }

        if (getKeyAlgorithm(wrappingKey).name !== wrapAlgorithm.name) {
            throw new DOMException('Wrapping key algorithm mismatch', 'InvalidAccessError');
        }

        const exported = await this.exportKey(format, key);
        const data = format === 'jwk'
            ? new TextEncoder().encode(JSON.stringify(exported))
            : new Uint8Array(exported);

        switch (wrapAlgorithm.name) {
            case 'AES-CBC':
            case 'AES-CTR':
            case 'AES-GCM':
                return aesEncrypt(wrapAlgorithm, wrappingKey, data, 'wrapKey');
            case 'AES-KW':
                return aesKwWrap(wrappingKey, data);
            case 'RSA-OAEP':
                return rsaOaepEncrypt(wrapAlgorithm, wrappingKey, data, 'wrapKey');
            default:
                throw new DOMException(`Unrecognized algorithm name: ${wrapAlgorithm.name}`, 'NotSupportedError');
        }
    }

    async unwrapKey(format, wrappedKey, unwrappingKey, unwrapAlgorithm, unwrappedKeyAlgorithm, extractable, keyUsages) {
        wrappedKey = copyBufferSource(wrappedKey);
        unwrapAlgorithm = normalizeAlgorithm(unwrapAlgorithm);
        unwrappedKeyAlgorithm = normalizeAlgorithm(unwrappedKeyAlgorithm);
        keyUsages = normalizeUsages(keyUsages);

        // importKey() only looks at the length after decrypting. If it is an object, its value may differ by then.
        if (unwrappedKeyAlgorithm.name === 'HMAC') {
            unwrappedKeyAlgorithm = normalizeHmacKeyAlgorithm(unwrappedKeyAlgorithm);
        }

        if (!hasKeyUsage(unwrappingKey, 'unwrapKey')) {
            throw new DOMException('Key does not support the "unwrapKey" operation', 'InvalidAccessError');
        }

        if (getKeyAlgorithm(unwrappingKey).name !== unwrapAlgorithm.name) {
            throw new DOMException('Unwrapping key algorithm mismatch', 'InvalidAccessError');
        }

        let decrypted;

        switch (unwrapAlgorithm.name) {
            case 'AES-CBC':
            case 'AES-CTR':
            case 'AES-GCM':
                decrypted = await aesDecrypt(unwrapAlgorithm, unwrappingKey, wrappedKey, 'unwrapKey');
                break;
            case 'AES-KW':
                decrypted = await aesKwUnwrap(unwrappingKey, wrappedKey);
                break;
            case 'RSA-OAEP':
                decrypted = await rsaOaepDecrypt(unwrapAlgorithm, unwrappingKey, wrappedKey, 'unwrapKey');
                break;
            default:
                throw new DOMException(`Unrecognized algorithm name: ${unwrapAlgorithm.name}`, 'NotSupportedError');
        }

        let keyData;

        if (format === 'jwk') {
            // Trim trailing zero bytes (AES-KW pads to 8-byte boundary)
            const bytes = new Uint8Array(decrypted);
            let end = bytes.length;

            while (end > 0 && bytes[end - 1] === 0) {
                end--;
            }

            keyData = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)));
        } else {
            keyData = decrypted;
        }

        return this.importKey(format, keyData, unwrappedKeyAlgorithm, extractable, keyUsages);
    }

    async exportKey(format, key) {
        const algoName = getKeyAlgorithm(key).name;

        switch (algoName) {
            case 'HMAC':
                return hmacExportKey(format, key);
            case 'AES-CBC':
            case 'AES-CTR':
            case 'AES-GCM':
            case 'AES-KW':
                return aesExportKey(format, key);
            case 'PBKDF2':
            case 'HKDF':
                throw new DOMException('KDF keys are not exportable', 'InvalidAccessError');
            case 'ECDSA':
            case 'ECDH':
                return ecExportKey(format, key);
            case 'Ed25519':
                return ed25519ExportKey(format, key);
            case 'X25519':
                return x25519ExportKey(format, key);
            case 'RSA-OAEP':
            case 'RSA-PSS':
            case 'RSASSA-PKCS1-v1_5':
                return rsaExportKey(format, key);
            default:
                throw new DOMException(`Unrecognized algorithm name: ${algoName}`, 'NotSupportedError');
        }
    }
}

for (const name of Object.getOwnPropertyNames(SubtleCrypto.prototype)) {
    if (name !== 'constructor') {
        Object.defineProperty(SubtleCrypto.prototype, name, { enumerable: true });
    }
}

Object.defineProperty(SubtleCrypto.prototype, Symbol.toStringTag, { configurable: true, value: 'SubtleCrypto' });

export const subtle = new SubtleCrypto(kCtor);
