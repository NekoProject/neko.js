import assert from 'neko:assert';

// An own property `extractable` hides the getter of a key. It must not make a key extractable.

const { subtle } = crypto;
const bytes = new Uint8Array(32).fill(7);
const rsa = { modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' };
const replace = (key, value) => Object.defineProperty(key, 'extractable', { value });

async function refused(promise, message) {
    const error = await promise.then(() => null, e => e);

    assert.eq(error?.name, 'InvalidAccessError', message);
}

const wrapping = await subtle.importKey('raw', bytes, 'AES-GCM', false, [ 'wrapKey' ]);
const gcm = { name: 'AES-GCM', iv: new Uint8Array(12) };

for (const [ algorithm, usage, format ] of [
    [ { name: 'HMAC', hash: 'SHA-256' }, 'sign', 'raw' ],
    [ { name: 'AES-GCM', length: 256 }, 'encrypt', 'raw' ],
    [ { name: 'AES-KW', length: 256 }, 'wrapKey', 'raw' ],
    [ { name: 'ECDSA', namedCurve: 'P-256' }, 'sign', 'pkcs8' ],
    [ { name: 'ECDH', namedCurve: 'P-256' }, 'deriveBits', 'pkcs8' ],
    [ { name: 'Ed25519' }, 'sign', 'pkcs8' ],
    [ { name: 'X25519' }, 'deriveBits', 'pkcs8' ],
    [ { name: 'RSA-PSS', ...rsa }, 'sign', 'pkcs8' ],
    [ { name: 'RSA-OAEP', ...rsa }, 'decrypt', 'pkcs8' ],
]) {
    const result = await subtle.generateKey(algorithm, false, [ usage ]);
    const key = result.privateKey ?? result;

    replace(key, true);

    for (const f of [ format, 'jwk' ]) {
        await refused(subtle.exportKey(f, key), `${algorithm.name}: exportKey ${f}`);
        await refused(subtle.wrapKey(f, key, wrapping, gcm), `${algorithm.name}: wrapKey ${f}`);
    }
}

const extractable = await subtle.importKey('raw', bytes, 'AES-GCM', true, [ 'encrypt' ]);

replace(extractable, false);
assert.eq(new Uint8Array(await subtle.exportKey('raw', extractable)), bytes);
assert.eq((await subtle.exportKey('jwk', extractable)).ext, true);
assert.eq((await subtle.wrapKey('raw', extractable, wrapping, gcm)).byteLength, 48);
