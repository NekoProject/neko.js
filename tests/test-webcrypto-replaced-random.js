import assert from 'neko:assert';

// As in Node the methods of crypto can be replaced, by a test that wants fixed values for one. Keys
// are still random then.

crypto.getRandomValues = array => array.fill(1);
crypto.randomUUID = () => 'fixed';

assert.eq(crypto.getRandomValues(new Uint8Array(2)), new Uint8Array([ 1, 1 ]));
assert.eq(crypto.randomUUID(), 'fixed');

for (const algorithm of [ { name: 'AES-GCM', length: 256 }, { name: 'HMAC', hash: 'SHA-256' } ]) {
    const usages = algorithm.name === 'HMAC' ? [ 'sign' ] : [ 'encrypt' ];
    const raw = async () => {
        const key = await crypto.subtle.generateKey(algorithm, true, usages);

        return new Uint8Array(await crypto.subtle.exportKey('raw', key)).toString();
    };

    assert.notEqual(await raw(), await raw(), algorithm.name);
}

delete crypto.randomUUID;
assert.notEqual(crypto.randomUUID(), 'fixed');
