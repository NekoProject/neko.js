import assert from 'neko:assert';

// All encodings of the eight points of small order. Under such a key, one signature fits many messages
// without any private key: here R is the neutral element and S is 0. The number is the one-byte message
// that satisfies the equation. Web Crypto imports these keys, but verify() must return false.

const keys = [
    [ '0100000000000000000000000000000000000000000000000000000000000000', 0 ],
    [ '0100000000000000000000000000000000000000000000000000000000000080', 0 ],
    [ 'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', 1 ],
    [ 'ecffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 7 ],
    [ '0000000000000000000000000000000000000000000000000000000000000000', 4 ],
    [ '0000000000000000000000000000000000000000000000000000000000000080', 7 ],
    [ '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc05', 8 ],
    [ '26e8958fc2b227b045c3f489f2ef98f0d5dfac05d3c63339b13802886d53fc85', 2 ],
    [ 'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac037a', 13 ],
    [ 'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa', 0 ],
    // Not canonical: y is not below 2^255 - 19.
    [ 'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', 4 ],
    [ 'edffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 0 ],
    [ 'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff7f', 0 ],
    [ 'eeffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff', 0 ],
];

const signature = new Uint8Array(64);

signature[0] = 1;

for (const [ hex, message ] of keys) {
    const key = await crypto.subtle.importKey('raw', Uint8Array.fromHex(hex), 'Ed25519', true, [ 'verify' ]);
    const valid = await crypto.subtle.verify('Ed25519', key, signature, new Uint8Array([ message ]));

    assert.eq(valid, false, hex);
}
