import assert from 'neko:assert';

// One buffer for all signatures, overwritten or transferred while verify() is pending: each is checked
// as it was at the call.

const { subtle } = crypto;
const rsa = { modulusLength: 1024, publicExponent: new Uint8Array([ 1, 0, 1 ]), hash: 'SHA-256' };
const messages = [ 1, 2, 3 ].map(n => new Uint8Array(100).fill(n));

for (const algorithm of [
    { name: 'HMAC', hash: 'SHA-256' },
    { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' },
    { name: 'Ed25519' },
    { name: 'RSASSA-PKCS1-v1_5', ...rsa },
    { name: 'RSA-PSS', ...rsa, saltLength: 32 },
]) {
    const { name } = algorithm;
    const key = await subtle.generateKey(algorithm, false, [ 'sign', 'verify' ]);
    const signatures = [];

    for (const message of messages) {
        signatures.push(new Uint8Array(await subtle.sign(algorithm, key.privateKey ?? key, message)));
    }

    const signature = new Uint8Array(signatures[0].length);
    const data = new Uint8Array(messages[0].length);
    const jobs = [];

    for (const [ i, message ] of messages.entries()) {
        signature.set(signatures[i]);
        data.set(message);
        jobs.push(subtle.verify(algorithm, key.publicKey ?? key, signature, data));
    }

    structuredClone(null, { transfer: [ signature.buffer, data.buffer ] });
    assert.eq(signature.length + data.length, 0, `${name}: the buffers can be transferred meanwhile`);
    assert.eq(await Promise.all(jobs), [ true, true, true ], `${name}: each signature is valid`);
}
