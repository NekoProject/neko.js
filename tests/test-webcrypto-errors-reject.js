import assert from 'neko:assert';

// The methods return a promise whatever they are given: errors reject it, and are not thrown at the
// caller, not even those of the caller's own getters.

const { subtle } = crypto;
const data = new Uint8Array(16);
const throwing = {
    get name() {
        throw new RangeError('from the getter');
    },
};
const calls = {
    digest: algorithm => subtle.digest(algorithm, data),
    encrypt: algorithm => subtle.encrypt(algorithm, null, data),
    decrypt: algorithm => subtle.decrypt(algorithm, null, data),
    sign: algorithm => subtle.sign(algorithm, null, data),
    verify: algorithm => subtle.verify(algorithm, null, data, data),
    deriveBits: algorithm => subtle.deriveBits(algorithm, null, 128),
    deriveKey: algorithm => subtle.deriveKey(algorithm, null, { name: 'AES-GCM', length: 128 }, false, [ 'encrypt' ]),
    generateKey: algorithm => subtle.generateKey(algorithm, false, [ 'encrypt' ]),
    importKey: algorithm => subtle.importKey('raw', data, algorithm, false, [ 'encrypt' ]),
    wrapKey: algorithm => subtle.wrapKey('raw', null, null, algorithm),
    unwrapKey: algorithm => subtle.unwrapKey('raw', data, null, algorithm, 'AES-GCM', false, [ 'encrypt' ]),
};

for (const [ method, call ] of Object.entries(calls)) {
    for (const [ algorithm, expected ] of [ [ throwing, 'RangeError' ], [ { name: 5 }, null ], [ null, null ], [ 'nope', null ] ]) {
        let promise;

        try {
            promise = call(algorithm);
        } catch (e) {
            assert.fail(`${method} threw ${e}`);
        }

        const error = await promise.then(() => null, e => e);

        assert.ok(error instanceof Error, `${method} rejects (${error})`);

        if (expected) {
            assert.eq(error.name, expected, `${method} rejects with the error of the getter`);
        }
    }
}
