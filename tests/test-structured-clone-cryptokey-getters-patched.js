import assert from 'neko:assert';

// A program that replaces built-ins while a key is made, or while its getters are read, must not
// get the objects that structured clone writes. Otherwise a copy can do more than the key.

const { apply, construct } = Reflect;
const { subtle } = crypto;
const iterator = Array.prototype[Symbol.iterator];
const SavedUint8Array = Uint8Array;
const lists = [];
const views = [];
const rsa = { name: 'RSA-PSS', modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' };

Array.prototype[Symbol.iterator] = function() {
    lists.push(this);

    return apply(iterator, this, []);
};
globalThis.Uint8Array = new Proxy(SavedUint8Array, {
    construct(target, args) {
        const view = construct(target, args);

        views.push(args[0], view);

        return view;
    },
});

let key, publicKey, usages, algorithm, found;

try {
    key = await subtle.generateKey({ name: 'AES-GCM', length: 128 }, false, [ 'encrypt' ]);
    ({ publicKey } = await subtle.generateKey(rsa, false, [ 'sign', 'verify' ]));
    found = [ lists.length, views.length ];
    ({ usages } = key);
    ({ algorithm } = publicKey);
} finally {
    Array.prototype[Symbol.iterator] = iterator;
    globalThis.Uint8Array = SavedUint8Array;
}

assert.ok(found[0] > 0 && found[1] > 0, 'the built-ins were replaced');
assert.eq([ lists.length, views.length ], found, 'the getters use none of them');

for (const list of lists) {
    if (!Object.isFrozen(list)) {
        list.push('decrypt');
        Object.defineProperty(list, 0, { enumerable: true, get: () => assert.fail('getter called') });
    }
}

for (const view of views) {
    if (ArrayBuffer.isView(view) && view.byteLength === 3) {
        view.fill(0);
    }
}

const copy = structuredClone({ key, publicKey });

assert.eq(usages, [ 'encrypt' ]);
assert.eq(copy.key.usages, [ 'encrypt' ]);
assert.eq(algorithm.publicExponent, new Uint8Array([ 1, 0, 1 ]));
assert.eq(copy.publicKey.algorithm, algorithm);
