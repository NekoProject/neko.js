import core from 'tjs:internal/core';

import { CryptoKey } from './crypto-key.js';
import { subtle, SubtleCrypto } from './subtle.js';


const TypedArrayPrototype = Object.getPrototypeOf(Uint8Array.prototype);
const TypedArrayProto_toStringTag = Object.getOwnPropertyDescriptor(TypedArrayPrototype, Symbol.toStringTag).get;

function getRandomValues(obj) {
    const type = TypedArrayProto_toStringTag.call(obj);

    switch (type) {
        case 'Int8Array':
        case 'Uint8Array':
        case 'Uint8ClampedArray':
        case 'Int16Array':
        case 'Uint16Array':
        case 'Int32Array':
        case 'Uint32Array':
        case 'BigInt64Array':
        case 'BigUint64Array':
            break;
        default:
            throw new TypeError('Argument 1 of Crypto.getRandomValues does not implement interface ArrayBufferView');
    }

    if (obj.byteLength > 65536) {
        throw new DOMException('The requested length exceeds 65536 bytes', 'QuotaExceededError');
    }

    core.random(obj.buffer, obj.byteOffset, obj.byteLength);

    return obj;
}

function randomUUID() {
    return core.randomUUID();
}

const kCtor = Symbol('kCtor');

class Crypto {
    constructor(token) {
        if (token !== kCtor) {
            throw new TypeError('Illegal constructor');
        }
    }

    get subtle() {
        return subtle;
    }
}

Object.defineProperties(Crypto.prototype, {
    subtle: { enumerable: true },
    getRandomValues: { enumerable: true, configurable: true, writable: true, value: getRandomValues },
    randomUUID: { enumerable: true, configurable: true, writable: true, value: randomUUID },
    [Symbol.toStringTag]: { configurable: true, value: 'Crypto' },
});

for (const [ name, value ] of Object.entries({ Crypto, CryptoKey, SubtleCrypto })) {
    Object.defineProperty(globalThis, name, {
        enumerable: false,
        configurable: true,
        writable: true,
        value
    });
}

Object.defineProperty(globalThis, 'crypto', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: new Crypto(kCtor)
});
