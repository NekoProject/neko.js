import assert from 'neko:assert';

// Whatever a method takes is copied during the call. Right after it, each input is overwritten in one
// round and transferred in the other, and the result has to be that of the bytes there were.

const { subtle } = crypto;
const bytes = (length, value) => new Uint8Array(length).fill(value);
const secret = (name, usages) => subtle.importKey('raw', bytes(16, 3), name, true, usages);
const raw = key => subtle.exportKey('raw', key);

const oaep = await subtle.generateKey(
    { name: 'RSA-OAEP', modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-1' },
    true, [ 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey' ]);
const exported = await secret('AES-GCM', [ 'encrypt' ]);
const cases = {
    digest: {
        inputs: () => ({ data: bytes(100, 7) }),
        run: ({ data }) => subtle.digest('SHA-256', data),
    },
    'digest of a part': {
        inputs: () => ({ data: bytes(100, 7).subarray(10, 20) }),
        run: ({ data }) => subtle.digest('SHA-256', data),
    },
    'RSA-OAEP encrypt': {
        inputs: () => ({ data: bytes(20, 7), label: bytes(8, 1) }),
        run: async ({ data, label }) => {
            const ciphertext = await subtle.encrypt({ name: 'RSA-OAEP', label }, oaep.publicKey, data);

            return subtle.decrypt({ name: 'RSA-OAEP', label: bytes(8, 1) }, oaep.privateKey, ciphertext);
        },
    },
    'RSA-OAEP wrapKey': {
        inputs: () => ({ label: bytes(8, 1) }),
        run: async ({ label }) => {
            const wrapped = await subtle.wrapKey('raw', exported, oaep.publicKey, { name: 'RSA-OAEP', label });

            return subtle.decrypt({ name: 'RSA-OAEP', label: bytes(8, 1) }, oaep.privateKey, wrapped);
        },
    },
    'RSA generateKey': {
        inputs: () => ({ publicExponent: new Uint8Array([ 1, 0, 1 ]) }),
        run: async ({ publicExponent }) => {
            const { publicKey } = await subtle.generateKey(
                { name: 'RSA-PSS', modulusLength: 1024, publicExponent, hash: 'SHA-256' }, false, [ 'sign' ]);

            return publicKey.algorithm.publicExponent;
        },
    },
    HKDF: {
        inputs: () => ({ salt: bytes(16, 1), info: bytes(16, 2) }),
        run: async (params, key) => subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', ...params }, key, 256),
        key: await subtle.importKey('raw', bytes(16, 3), 'HKDF', false, [ 'deriveBits' ]),
    },
    PBKDF2: {
        inputs: () => ({ salt: bytes(16, 1) }),
        run: async (params, key) => subtle.deriveBits(
            { name: 'PBKDF2', hash: 'SHA-256', iterations: 2, ...params }, key, 256),
        key: await subtle.importKey('raw', bytes(16, 3), 'PBKDF2', false, [ 'deriveBits' ]),
    },
};

for (const [ name, extra, params ] of [
    [ 'AES-CBC', {}, () => ({ iv: bytes(16, 9) }) ],
    [ 'AES-CTR', { length: 64 }, () => ({ counter: bytes(16, 9) }) ],
    [ 'AES-GCM', {}, () => ({ iv: bytes(12, 9), additionalData: bytes(20, 5) }) ],
    [ 'AES-KW', {}, () => ({}) ],
]) {
    const wrapping = await secret(name, [ 'wrapKey', 'unwrapKey' ]);
    const wrapped = await subtle.wrapKey('raw', exported, wrapping, { name, ...extra, ...params() });

    cases[`${name} wrapKey`] = {
        inputs: params,
        run: given => subtle.wrapKey('raw', exported, wrapping, { name, ...extra, ...given }),
    };
    cases[`${name} unwrapKey`] = {
        inputs: () => ({ wrapped: new Uint8Array(wrapped.slice()), ...params() }),
        run: ({ wrapped, ...given }) => subtle.unwrapKey(
            'raw', wrapped, wrapping, { name, ...extra, ...given }, 'AES-GCM', true, [ 'encrypt' ]).then(raw),
    };

    if (name === 'AES-KW') {
        continue;
    }

    const key = await secret(name, [ 'encrypt', 'decrypt' ]);
    const ciphertext = await subtle.encrypt({ name, ...extra, ...params() }, key, bytes(100, 7));

    cases[`${name} encrypt`] = {
        inputs: () => ({ data: bytes(100, 7), ...params() }),
        run: ({ data, ...given }) => subtle.encrypt({ name, ...extra, ...given }, key, data),
    };
    cases[`${name} decrypt`] = {
        inputs: () => ({ data: new Uint8Array(ciphertext.slice()), ...params() }),
        run: ({ data, ...given }) => subtle.decrypt({ name, ...extra, ...given }, key, data),
    };
}

for (const [ name, { inputs, run, key } ] of Object.entries(cases)) {
    const expected = new Uint8Array(await run(inputs(), key));

    const written = inputs();
    const afterWrite = run(written, key);

    for (const [ input, view ] of Object.entries(written)) {
        view.fill(0xee);
        assert.ok(view.every(b => b === 0xee), `${name}: ${input} can be written to`);
    }

    const moved = inputs();
    const afterTransfer = run(moved, key);

    for (const [ input, view ] of Object.entries(moved)) {
        structuredClone(null, { transfer: [ view.buffer ] });
        assert.eq(view.length, 0, `${name}: ${input} can be transferred`);
    }

    assert.eq(new Uint8Array(await afterWrite), expected, `${name}: the result after a write`);
    assert.eq(new Uint8Array(await afterTransfer), expected, `${name}: the result after a transfer`);
}
