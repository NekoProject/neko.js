import assert from 'neko:assert';

const { subtle } = crypto;
const sender = new BroadcastChannel('cryptokey');
const receivers = [ new BroadcastChannel('cryptokey'), new BroadcastChannel('cryptokey') ];
const timer = setTimeout(() => assert.fail('timeout'), 10000);
const received = receivers.map(channel => new Promise(resolve => {
    channel.onmessage = event => resolve(event.data);
}));
const data = new Uint8Array(16);
const key = await subtle.generateKey({ name: 'HMAC', hash: 'SHA-256' }, false, [ 'sign' ]);
const signature = await subtle.sign('HMAC', key, data);

sender.postMessage(key);

for (const copy of await Promise.all(received)) {
    assert.ok(copy instanceof CryptoKey);
    assert.eq(await subtle.sign('HMAC', copy, data), signature);
}

clearTimeout(timer);
[ sender, ...receivers ].forEach(channel => channel.close());
