// Signs with the key it gets, and answers with a key of its own.
addEventListener('message', async ({ data: { key, data } }) => {
    const { subtle } = crypto;
    const algorithm = { name: 'AES-GCM', length: 256 };
    const own = await subtle.generateKey(algorithm, false, [ 'encrypt', 'decrypt' ]);
    const iv = new Uint8Array(12);

    postMessage({
        isKey: key instanceof CryptoKey,
        signature: await subtle.sign('HMAC', key, data),
        own,
        iv,
        encrypted: await subtle.encrypt({ name: 'AES-GCM', iv }, own, data),
    });
});
