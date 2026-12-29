import assert from 'neko:assert';

// A usage that no algorithm has is a TypeError, before anything else is looked at. One that only
// this algorithm does not have is a SyntaxError.

const { subtle } = crypto;
const bytes = new Uint8Array(16);
const errorName = promise => promise.then(() => 'no error', e => e.name);
const hkdf = { name: 'HKDF', hash: 'SHA-256', salt: bytes, info: bytes };
const hkdfKey = await subtle.importKey('raw', bytes, 'HKDF', false, [ 'deriveKey' ]);
const unwrappingKey = await subtle.importKey('raw', bytes, 'AES-KW', false, [ 'unwrapKey' ]);
const aes = { name: 'AES-GCM', length: 128 };

for (const [ method, make ] of Object.entries({
    importKey: usages => subtle.importKey('raw', bytes, aes, false, usages),
    generateKey: usages => subtle.generateKey(aes, false, usages),
    deriveKey: usages => subtle.deriveKey(hkdf, hkdfKey, aes, false, usages),
    unwrapKey: usages => subtle.unwrapKey('raw', bytes, unwrappingKey, 'AES-KW', aes, false, usages),
})) {
    for (const usages of [ [ 'foo' ], [ 'encrypt', 'foo' ], [ 'Encrypt' ], [ '' ], [ undefined ], 'encrypt', undefined ]) {
        assert.eq(await errorName(make(usages)), 'TypeError', `${method}: ${JSON.stringify(usages)}`);
    }
}

assert.eq(await errorName(subtle.importKey('raw', bytes.subarray(1), aes, false, [ 'foo' ])), 'TypeError');
assert.eq(await errorName(subtle.importKey('raw', bytes, aes, false, [ 'encrypt', 'sign' ])), 'SyntaxError');
assert.eq(await errorName(subtle.generateKey(aes, false, [ 'encrypt', 'sign' ])), 'SyntaxError');
