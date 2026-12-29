import assert from 'neko:assert';

// unwrapKey() checks the length for an HMAC key as importKey() does, but before it decrypts anything.

const { subtle } = crypto;
const aes = { name: 'AES-GCM', iv: new Uint8Array(12) };
const wrappingKey = await subtle.generateKey({ name: 'AES-GCM', length: 128 }, false, [ 'encrypt', 'unwrapKey' ]);
const wrapped = await subtle.encrypt(aes, wrappingKey, new Uint8Array(32).fill(0xff));
const unwrap = (length, data = wrapped) =>
    subtle.unwrapKey('raw', data, wrappingKey, aes, { name: 'HMAC', hash: 'SHA-256', length }, true, [ 'sign' ]);

const key = await unwrap(250);

assert.eq(key.algorithm.length, 250, 'length of the key');
assert.eq(new Uint8Array(await subtle.exportKey('raw', key)).at(-1), 0xc0, 'the last 6 bits are 0');

for (const [ length, name ] of [ [ 'abc', 'TypeError' ], [ 0, 'DataError' ], [ 128, 'DataError' ] ]) {
    const error = await unwrap(length).then(() => null, e => e);

    assert.eq(error?.name, name, `length ${length}`);
}

const error = await unwrap('abc', new Uint8Array(48)).then(() => null, e => e);

assert.eq(error?.name, 'TypeError', 'the length is checked before the data');

let current = 250;
const pending = unwrap({ valueOf: () => current });

current = 8;
assert.eq((await pending).algorithm.length, 250, 'the length is read during the call');
