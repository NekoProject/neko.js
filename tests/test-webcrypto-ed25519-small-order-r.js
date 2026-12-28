import assert from 'neko:assert';

// Signatures that satisfy the equation. Web Crypto requires false when their first half, the point R, is of
// small order. The last two are cases 2 and 3 of https://eprint.iacr.org/2020/1244.

const cases = [
    {
        name: 'R is the neutral element',
        key: 'ea4a6c63e29c520abef5507b132ec5f9954776aebebe7b92421eea691446d22c',
        signature: '0100000000000000000000000000000000000000000000000000000000000000' +
            'e63fa27d9a8e2c52ac19916b5e54267ce1374163b3c34d873c09db097826f008',
        message: '736d616c6c2052',
        valid: false,
    },
    {
        name: 'R is of order 8',
        key: 'f7badec5b8abeaf699583992219b7b223f1df3fbbea919844e3f7c554a43dd43',
        signature: 'c7176a703d4dd84fba3c0b760d10670f2a2053fa2c39ccc64ec7fd7792ac03fa' +
            '8c4bd45aecaca5b24fb97bc10ac27ac8751a7dfe1baff8b953ec9f5833ca260e',
        message: 'aebf3f2601a0c8c5d39cc7d8911642f740b78168218da8471772b35f9d35b9ab',
        valid: false,
    },
    {
        name: 'the key and R only have a component of small order',
        key: 'cdb267ce40c5cd45306fa5d2f29731459387dbf9eb933b7bd5aed9a765b88d4d',
        signature: '9046a64750444938de19f227bb80485e92b83fdb4b6506c160484c016cc1852f' +
            '87909e14428a7a1d62e9f22f3d3ad7802db02eb2e688b6c52fcd6648a98bd009',
        message: '9bd9f44f4dcc75bd531b56b2cd280b0bb38fc1cd6d1230e14861d861de092e79',
        valid: true,
    },
];

for (const { name, key, signature, message, valid } of cases) {
    const publicKey = await crypto.subtle.importKey('raw', Uint8Array.fromHex(key), 'Ed25519', true, [ 'verify' ]);
    const result = await crypto.subtle.verify(
        'Ed25519', publicKey, Uint8Array.fromHex(signature), Uint8Array.fromHex(message));

    assert.eq(result, valid, name);
}
