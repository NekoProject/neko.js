import assert from 'neko:assert';

// A key holds plain values, whatever it was made with. An object of the program in it could make
// copying fail, or run a getter then.

const { subtle } = crypto;
const secret = new Uint8Array(32);
const values = [
    [ () => {}, true ],
    [ { get a() {
        return assert.fail('getter called');
    } }, true ],
    [ 1, true ],
    [ 0, false ],
    [ '', false ],
    [ undefined, false ],
];

for (const [ value, extractable ] of values) {
    const key = await subtle.importKey('raw', secret, 'AES-GCM', value, [ 'encrypt' ]);

    assert.is(key.extractable, extractable);
    assert.is(structuredClone(key).extractable, extractable);
}

for (const length of [ 256, '256', { valueOf: () => 256 } ]) {
    const algorithm = { name: 'HMAC', hash: 'SHA-256', length };

    for (const key of [
        await subtle.generateKey(algorithm, true, [ 'sign' ]),
        await subtle.importKey('raw', secret, algorithm, true, [ 'sign' ]),
    ]) {
        assert.is(key.algorithm.length, 256);
        assert.is(structuredClone(key).algorithm.length, 256);
        assert.eq((await subtle.exportKey('raw', key)).byteLength, 32);
    }
}

const { publicKey } = await subtle.generateKey({
    name: 'RSA-PSS',
    modulusLength: { valueOf: () => 1024 },
    publicExponent: new Uint8Array([ 1, 0, 1 ]),
    hash: 'SHA-256',
}, false, [ 'sign', 'verify' ]);

assert.is(publicKey.algorithm.modulusLength, 1024);
assert.is(structuredClone(publicKey).algorithm.modulusLength, 1024);

// The usages are read once, so those that were checked are those of the key.
let reads = 0;
const usages = {
    * [Symbol.iterator]() {
        yield reads++ === 0 ? 'encrypt' : () => {};
    },
};
const key = await subtle.importKey('raw', secret, 'AES-GCM', false, usages);

assert.eq(reads, 1);
assert.eq(key.usages, [ 'encrypt' ]);
assert.eq(structuredClone(key).usages, [ 'encrypt' ]);
