import assert from 'neko:assert';

// The bytes of a key are pinned while the threadpool uses them. The copy has its own.

const { subtle } = crypto;
const params = { name: 'AES-GCM', iv: new Uint8Array(12) };
const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [ 'encrypt', 'decrypt' ]);
const data = new Uint8Array(4_000_000).fill(7);
const encrypting = subtle.encrypt(params, key, data);
const copy = structuredClone(key);
const decrypted = await subtle.decrypt(params, copy, await encrypting);

assert.eq(decrypted.byteLength, data.byteLength);
assert.eq(new Uint8Array(decrypted, 0, 100), data.subarray(0, 100));
assert.eq(await subtle.exportKey('raw', copy), await subtle.exportKey('raw', key));
assert.eq(await subtle.exportKey('raw', structuredClone(copy)), await subtle.exportKey('raw', key));
