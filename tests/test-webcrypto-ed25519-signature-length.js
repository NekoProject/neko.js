import assert from 'neko:assert';

// A signature has 64 bytes. Any other length is invalid, also when the additional bytes follow a valid
// signature.

const { subtle } = crypto;
const data = new TextEncoder().encode('data');
const { publicKey, privateKey } = await subtle.generateKey('Ed25519', false, [ 'sign', 'verify' ]);
const signature = new Uint8Array(await subtle.sign('Ed25519', privateKey, data));

assert.eq(signature.length, 64, 'length of a signature');
assert.eq(await subtle.verify('Ed25519', publicKey, signature, data), true, 'valid signature');

for (const length of [ 0, 1, 32, 63, 65, 128 ]) {
    const resized = new Uint8Array(length);

    resized.set(signature.subarray(0, length));
    assert.eq(await subtle.verify('Ed25519', publicKey, resized, data), false, `signature of ${length} bytes`);
}

// A missing byte must not be read from behind the view, nor the message from the end of the signature.
const signed = new Uint8Array([ ...signature, ...data ]);

assert.eq(await subtle.verify('Ed25519', publicKey, signed.subarray(0, 63), data), false, 'last byte cut off');
assert.eq(await subtle.verify('Ed25519', publicKey, signed, new Uint8Array(0)), false, 'message in the signature');
