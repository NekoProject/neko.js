import assert from 'neko:assert';

// `key.algorithm` is the program's copy, as in Node.js. What happens to it doesn't change the key
// that is copied, and can't make copying fail.

const { subtle } = crypto;
const data = new Uint8Array(16);
const hmac = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, [ 'sign' ]);
const signature = await subtle.sign('HMAC', hmac, data);
const { hash } = hmac.algorithm;

hash.log = () => {};
Object.defineProperty(hash, 'name', { enumerable: true, get: () => assert.fail('getter called') });

const copy = structuredClone(hmac);

assert.eq(copy.algorithm, { name: 'HMAC', hash: { name: 'SHA-256' }, length: 512 });
assert.eq(await subtle.sign('HMAC', copy, data), signature);

const { publicKey, privateKey } = await subtle.generateKey(
    { name: 'RSA-PSS', modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' }, false,
    [ 'sign', 'verify' ]);

publicKey.algorithm.publicExponent.fill(0);
structuredClone(null, { transfer: [ privateKey.algorithm.publicExponent.buffer ] });

for (const key of [ publicKey, privateKey ]) {
    assert.eq(structuredClone(key).algorithm.publicExponent, new Uint8Array([ 1, 0, 1 ]), key.type);
}
