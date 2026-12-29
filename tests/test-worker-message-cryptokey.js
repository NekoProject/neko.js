import assert from 'neko:assert';
import path from 'neko:path';

// A key that is not extractable can be used in another thread, in both directions.

const { subtle } = crypto;
const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-cryptokey.js'));
const received = new Promise((resolve, reject) => {
    worker.onmessage = event => resolve(event.data);
    worker.onerror = event => reject(event.error);
});
const data = new Uint8Array(1000).map((_, i) => i * 7);
const key = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-512' }, false, [ 'sign' ]);

worker.postMessage({ key, data });

const { isKey, signature, own, iv, encrypted } = await received;

worker.terminate();
assert.ok(isKey);
assert.eq(signature, await subtle.sign('HMAC', key, data));
assert.ok(own instanceof CryptoKey);
assert.eq(own.extractable, false);
assert.eq(own.usages, [ 'encrypt', 'decrypt' ]);
// The worker is gone: the key doesn't need the thread that made it.
assert.eq(new Uint8Array(await subtle.decrypt({ name: 'AES-GCM', iv }, own, encrypted)), data);
