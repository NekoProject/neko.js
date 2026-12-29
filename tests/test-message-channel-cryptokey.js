import assert from 'neko:assert';

const { subtle } = crypto;
const { port1, port2 } = new MessageChannel();
const received = new Promise(resolve => {
    port2.onmessage = event => resolve(event.data);
});
const data = new Uint8Array(16);
const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, [ 'sign', 'verify' ]);

port1.postMessage({ pair, again: pair.privateKey });

const { pair: { privateKey, publicKey }, again } = await received;
const params = { name: 'ECDSA', hash: 'SHA-256' };

assert.ok(privateKey instanceof CryptoKey);
assert.is(privateKey, again);
assert.eq(privateKey.type, 'private');
assert.eq(privateKey.extractable, false);
assert.eq(privateKey.algorithm, { name: 'ECDSA', namedCurve: 'P-256' });
assert.eq(privateKey.usages, [ 'sign' ]);
assert.ok(await subtle.verify(params, pair.publicKey, await subtle.sign(params, privateKey, data), data));
assert.ok(await subtle.verify(params, publicKey, await subtle.sign(params, pair.privateKey, data), data));

port1.close();
port2.close();
