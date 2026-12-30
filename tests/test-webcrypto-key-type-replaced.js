import assert from 'neko:assert';

// An own property `type` hides the getter of a key. The key must still work as what it is.

const { subtle } = crypto;
const data = new Uint8Array(32).fill(7);
const rsa = { modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' };

async function generate(algorithm, usages) {
    const { publicKey, privateKey } = await subtle.generateKey(algorithm, true, usages);

    Object.defineProperty(publicKey, 'type', { value: 'private' });
    Object.defineProperty(privateKey, 'type', { value: 'public' });

    return { publicKey, privateKey };
}

async function checkExports({ publicKey, privateKey }, name) {
    assert.notOk('d' in await subtle.exportKey('jwk', publicKey), `${name}: public JWK`);
    assert.ok('d' in await subtle.exportKey('jwk', privateKey), `${name}: private JWK`);
    assert.ok((await subtle.exportKey('spki', publicKey)).byteLength > 0, name);
    assert.ok((await subtle.exportKey('pkcs8', privateKey)).byteLength > 0, name);

    for (const [ format, key ] of [ [ 'pkcs8', publicKey ], [ 'spki', privateKey ] ]) {
        const error = await subtle.exportKey(format, key).then(() => null, e => e);

        assert.ok([ 'InvalidAccessError', 'NotSupportedError' ].includes(error?.name), `${name}: ${error}`);
    }
}

for (const [ algorithm, params ] of [
    [ { name: 'ECDSA', namedCurve: 'P-256' }, { hash: 'SHA-256' } ],
    [ { name: 'Ed25519' }, {} ],
    [ { name: 'RSA-PSS', ...rsa }, { saltLength: 32 } ],
    [ { name: 'RSASSA-PKCS1-v1_5', ...rsa }, {} ],
]) {
    const { name } = algorithm;
    const keys = await generate(algorithm, [ 'sign', 'verify' ]);
    const signature = await subtle.sign({ name, ...params }, keys.privateKey, data);

    assert.ok(await subtle.verify({ name, ...params }, keys.publicKey, signature, data), name);
    await checkExports(keys, name);
}

for (const algorithm of [ { name: 'ECDH', namedCurve: 'P-256' }, { name: 'X25519' } ]) {
    const { name } = algorithm;
    const keys = await generate(algorithm, [ 'deriveBits' ]);
    const secret = await subtle.deriveBits({ name, public: keys.publicKey }, keys.privateKey, 256);

    assert.eq(secret.byteLength, 32, name);
    await checkExports(keys, name);
}

const oaep = await generate({ name: 'RSA-OAEP', ...rsa }, [ 'encrypt', 'decrypt' ]);
const encrypted = await subtle.encrypt('RSA-OAEP', oaep.publicKey, data);

assert.eq(new Uint8Array(await subtle.decrypt('RSA-OAEP', oaep.privateKey, encrypted)), data);
await checkExports(oaep, 'RSA-OAEP');
