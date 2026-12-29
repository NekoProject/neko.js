import core from 'tjs:internal/core';

import { registerCloneable } from '../cloneable.js';

const { freeze } = Object;
const kCtor = Symbol('kCtor');

// Set in the static block of CryptoKey: only code in the class can read #data.
let getData;

// Programs must never get these bytes, because the key may not be extractable.
export function getKeyData(key) {
    return getData(key)?.keyData;
}

// Operations must read this and not key.algorithm: a program can change what that returns.
export function getKeyAlgorithm(key) {
    if (!(key instanceof CryptoKey)) {
        throw new TypeError('key must be a CryptoKey');
    }

    return getData(key).algorithm;
}

export function createCryptoKey(type, extractable, algorithm, usages, keyData) {
    // A program that has replaced Uint8Array or the iterator of arrays may hold the originals.
    const own = core.structuredClone({ algorithm, usages });

    return new CryptoKey(kCtor, { type, extractable: !!extractable, ...own, keyData });
}

export class CryptoKey {
    // Structured clone writes this object as it is, so a program must not get hold of what is in
    // it. core.structuredClone() copies without running code that a program can replace.
    #data;
    #algorithm;
    #usages;

    constructor(token, data) {
        if (token !== kCtor) {
            throw new TypeError('Illegal constructor');
        }

        core.markCloneable(this);
        this.#data = data;
    }

    get type() {
        return this.#data.type;
    }

    get extractable() {
        return this.#data.extractable;
    }

    get algorithm() {
        this.#algorithm ??= freeze(core.structuredClone(this.#data.algorithm));

        return this.#algorithm;
    }

    get usages() {
        this.#usages ??= freeze(core.structuredClone(this.#data.usages));

        return this.#usages;
    }

    static {
        getData = object => (#data in object ? object.#data : undefined);
    }
}

registerCloneable(getData, data => new CryptoKey(kCtor, data));

Object.defineProperties(CryptoKey.prototype, {
    type: { enumerable: true },
    extractable: { enumerable: true },
    algorithm: { enumerable: true },
    usages: { enumerable: true },
    [Symbol.toStringTag]: { configurable: true, value: 'CryptoKey' },
});
