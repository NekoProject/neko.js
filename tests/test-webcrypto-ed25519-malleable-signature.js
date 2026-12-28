import assert from 'neko:assert';

// The second half of a signature is the number S, in little-endian order. Adding the group order L to it
// must not give another valid signature (RFC 8032, section 5.1.7).

const L = 2n ** 252n + 27742317777372353535851937790883648493n;

const { subtle } = crypto;
const { publicKey, privateKey } = await subtle.generateKey('Ed25519', false, [ 'sign', 'verify' ]);
const data = new TextEncoder().encode('redeem once');
const signature = new Uint8Array(await subtle.sign('Ed25519', privateKey, data));

assert.eq(await subtle.verify('Ed25519', publicKey, signature, data), true, 'the signature is valid');

for (let n = 1n; n <= 15n; n++) {
    const changed = signature.slice();
    let rest = n * L;

    for (let i = 32; i < 64; i++) {
        rest += BigInt(changed[i]);
        changed[i] = Number(rest & 255n);
        rest >>= 8n;
    }

    assert.eq(rest, 0n, `S + ${n}L fits in 32 bytes`);
    assert.eq(await subtle.verify('Ed25519', publicKey, changed, data), false, `S + ${n}L is refused`);
}
