import assert from 'neko:assert';

// An own property `usages` hides the getter of a key. The key must still only work for the usages
// it was made with.

const { subtle } = crypto;
const data = new Uint8Array(32).fill(7);
const rsa = { modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' };
const all = [ 'encrypt', 'decrypt', 'sign', 'verify', 'deriveKey', 'deriveBits', 'wrapKey', 'unwrapKey' ];
const replace = (key, usages) => Object.defineProperty(key, 'usages', { value: usages });

async function refused(promise, message) {
    const error = await promise.then(() => null, e => e);

    assert.eq(error?.name, 'InvalidAccessError', message);
}

async function generate(algorithm, usages) {
    const result = await subtle.generateKey(algorithm, true, usages);

    for (const key of result.privateKey ? [ result.privateKey, result.publicKey ] : [ result ]) {
        replace(key, all);
    }

    return result;
}

const hmac = { name: 'HMAC', hash: 'SHA-256' };
const secret = await subtle.importKey('raw', data, hmac, true, [ 'sign' ]);

await refused(subtle.sign('HMAC', await generate(hmac, [ 'verify' ]), data), 'HMAC sign');
await refused(subtle.verify('HMAC', await generate(hmac, [ 'sign' ]), data, data), 'HMAC verify');

for (const [ name, params ] of [
    [ 'AES-GCM', { iv: new Uint8Array(12) } ],
    [ 'AES-CBC', { iv: new Uint8Array(16) } ],
    [ 'AES-CTR', { counter: new Uint8Array(16), length: 64 } ],
]) {
    const algorithm = { name, ...params };
    const wrapOnly = await generate({ name, length: 256 }, [ 'wrapKey', 'unwrapKey' ]);
    const encryptOnly = await generate({ name, length: 256 }, [ 'encrypt', 'decrypt' ]);

    await refused(subtle.encrypt(algorithm, wrapOnly, data), `${name} encrypt`);
    await refused(subtle.decrypt(algorithm, wrapOnly, data), `${name} decrypt`);
    await refused(subtle.wrapKey('raw', secret, encryptOnly, algorithm), `${name} wrapKey`);
    await refused(subtle.unwrapKey('raw', data, encryptOnly, algorithm, hmac, true, [ 'sign' ]), `${name} unwrapKey`);
}

const kw = { name: 'AES-KW', length: 256 };

await refused(subtle.wrapKey('raw', secret, await generate(kw, [ 'unwrapKey' ]), 'AES-KW'), 'AES-KW wrapKey');
await refused(
    subtle.unwrapKey('raw', data, await generate(kw, [ 'wrapKey' ]), 'AES-KW', hmac, true, [ 'sign' ]),
    'AES-KW unwrapKey');

const oaep = await generate({ name: 'RSA-OAEP', ...rsa }, [ 'wrapKey', 'unwrapKey' ]);

await refused(subtle.encrypt('RSA-OAEP', oaep.publicKey, data), 'RSA-OAEP encrypt');
await refused(subtle.decrypt('RSA-OAEP', oaep.privateKey, new Uint8Array(128)), 'RSA-OAEP decrypt');

// The usages of a public key can be empty.
for (const [ algorithm, params ] of [
    [ { name: 'RSA-PSS', ...rsa }, { saltLength: 32 } ],
    [ { name: 'RSASSA-PKCS1-v1_5', ...rsa }, {} ],
    [ { name: 'ECDSA', namedCurve: 'P-256' }, { hash: 'SHA-256' } ],
    [ { name: 'Ed25519' }, {} ],
]) {
    const { publicKey } = await generate(algorithm, [ 'sign' ]);

    await refused(subtle.verify({ name: algorithm.name, ...params }, publicKey, data, data), algorithm.name);
}

const bits = { hash: 'SHA-256', salt: data, info: data, iterations: 1 };

for (const [ usage, other ] of [ [ 'deriveBits', 'deriveKey' ], [ 'deriveKey', 'deriveBits' ] ]) {
    const keys = [];

    for (const name of [ 'PBKDF2', 'HKDF' ]) {
        const key = await subtle.importKey('raw', data, name, false, [ other ]);

        replace(key, all);
        keys.push([ { name, ...bits }, key ]);
    }

    for (const algorithm of [ { name: 'ECDH', namedCurve: 'P-256' }, { name: 'X25519' } ]) {
        const { publicKey, privateKey } = await generate(algorithm, [ other ]);

        keys.push([ { name: algorithm.name, public: publicKey }, privateKey ]);
    }

    for (const [ algorithm, key ] of keys) {
        const promise = usage === 'deriveBits'
            ? subtle.deriveBits(algorithm, key, 256)
            : subtle.deriveKey(algorithm, key, { name: 'AES-GCM', length: 256 }, true, [ 'encrypt' ]);

        await refused(promise, `${algorithm.name} ${usage}`);
    }
}

replace(secret, []);
assert.eq((await subtle.sign('HMAC', secret, data)).byteLength, 32);
assert.eq((await subtle.exportKey('jwk', secret)).key_ops, [ 'sign' ]);
