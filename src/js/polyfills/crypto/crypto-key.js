// Raw key bytes live in a module-private WeakMap so that algorithm modules can
// reach them via getKeyData(key) without exposing them on the public API of
// CryptoKey.
const keyDataMap = new WeakMap();
const kCtor = Symbol('kCtor');

export function getKeyData(key) {
    return keyDataMap.get(key);
}

export function createCryptoKey(type, extractable, algorithm, usages, keyData) {
    return new CryptoKey(kCtor, type, extractable, algorithm, usages, keyData);
}

export class CryptoKey {
    #type;
    #extractable;
    #algorithm;
    #usages;

    constructor(token, type, extractable, algorithm, usages, keyData) {
        if (token !== kCtor) {
            throw new TypeError('Illegal constructor');
        }

        this.#type = type;
        this.#extractable = extractable;
        this.#algorithm = Object.freeze({ ...algorithm });
        this.#usages = Object.freeze([ ...usages ]);
        keyDataMap.set(this, keyData);
    }

    get type() {
        return this.#type;
    }

    get extractable() {
        return this.#extractable;
    }

    get algorithm() {
        return this.#algorithm;
    }

    get usages() {
        return this.#usages;
    }
}

Object.defineProperties(CryptoKey.prototype, {
    type: { enumerable: true },
    extractable: { enumerable: true },
    algorithm: { enumerable: true },
    usages: { enumerable: true },
    [Symbol.toStringTag]: { configurable: true, value: 'CryptoKey' },
});
