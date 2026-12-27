const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 128 }, false, [ 'encrypt' ]);

self.postMessage([
    key instanceof CryptoKey,
    crypto instanceof Crypto,
    crypto.subtle instanceof SubtleCrypto,
    key[Symbol.toStringTag],
]);
