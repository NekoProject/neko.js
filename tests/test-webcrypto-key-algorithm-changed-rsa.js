import assert from 'neko:assert';

// Changing the hash in `key.algorithm` must not change which one an RSA key uses. The untouched copy
// of the pair shows what each result was really made with.

const { subtle } = crypto;
const data = new Uint8Array(16).fill(7);
const params = { modulusLength: 2048, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' };

async function changedPair(name, usages) {
    const pair = await subtle.generateKey({ name, ...params }, true, usages);
    const untouched = structuredClone(pair);

    pair.publicKey.algorithm.hash.name = 'SHA-1';
    pair.privateKey.algorithm.hash.name = 'SHA-1';

    return { pair, untouched };
}

for (const [ name, alg ] of [ [ 'RSASSA-PKCS1-v1_5', 'RS256' ], [ 'RSA-PSS', 'PS256' ] ]) {
    const { pair, untouched } = await changedPair(name, [ 'sign', 'verify' ]);
    const algorithm = { name, saltLength: 32 };
    const signature = await subtle.sign(algorithm, pair.privateKey, data);
    const expected = await subtle.sign(algorithm, untouched.privateKey, data);

    assert.ok(await subtle.verify(algorithm, untouched.publicKey, signature, data), `${name} sign`);
    assert.ok(await subtle.verify(algorithm, pair.publicKey, expected, data), `${name} verify`);
    assert.eq((await subtle.exportKey('jwk', pair.publicKey)).alg, alg);
}

const { pair, untouched } = await changedPair('RSA-OAEP', [ 'encrypt', 'decrypt', 'wrapKey', 'unwrapKey' ]);
const encrypted = await subtle.encrypt('RSA-OAEP', pair.publicKey, data);
const expected = await subtle.encrypt('RSA-OAEP', untouched.publicKey, data);

assert.eq(new Uint8Array(await subtle.decrypt('RSA-OAEP', untouched.privateKey, encrypted)), data, 'encrypt');
assert.eq(new Uint8Array(await subtle.decrypt('RSA-OAEP', pair.privateKey, expected)), data, 'decrypt');
assert.eq((await subtle.exportKey('jwk', pair.publicKey)).alg, 'RSA-OAEP-256');

const secret = await subtle.importKey('raw', data, 'AES-GCM', true, [ 'encrypt' ]);
const wrapped = await subtle.wrapKey('raw', secret, pair.publicKey, 'RSA-OAEP');
const unwrapped = await subtle.unwrapKey('raw', wrapped, untouched.privateKey, 'RSA-OAEP', 'AES-GCM', true, [ 'encrypt' ]);

assert.eq(new Uint8Array(await subtle.exportKey('raw', unwrapped)), data, 'wrapKey');
