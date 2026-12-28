import assert from 'neko:assert';

const sender = new BroadcastChannel('blob');
const receivers = [ new BroadcastChannel('blob'), new BroadcastChannel('blob') ];
const timer = setTimeout(() => assert.fail('timeout'), 10000);
const received = receivers.map(channel => new Promise(resolve => {
    channel.onmessage = event => resolve(event.data);
}));

sender.postMessage([ new Blob([ 'abc' ]), new File([ 'xyz' ], 'a.txt') ]);

for (const [ blob, file ] of await Promise.all(received)) {
    assert.ok(blob instanceof Blob);
    assert.eq(await blob.text(), 'abc');
    assert.eq(file.name, 'a.txt');
    assert.eq(await file.text(), 'xyz');
}

clearTimeout(timer);
[ sender, ...receivers ].forEach(channel => channel.close());
