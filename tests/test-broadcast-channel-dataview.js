import assert from 'neko:assert';

const sender = new BroadcastChannel('dataview');
const receivers = [ new BroadcastChannel('dataview'), new BroadcastChannel('dataview') ];

function next(channel) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    channel.onmessage = e => {
        clearTimeout(timer);
        resolve(e.data);
    };
    channel.onmessageerror = () => reject(new Error('messageerror'));

    return promise;
}

try {
    const results = Promise.all(receivers.map(next));

    sender.postMessage(new DataView(new Uint8Array([ 0, 7, 8, 9 ]).buffer, 1, 2));

    const [ first, second ] = await results;

    for (const view of [ first, second ]) {
        assert.ok(view instanceof DataView, 'received a DataView');
        assert.eq(view.byteOffset, 1, 'byteOffset');
        assert.eq(view.byteLength, 2, 'byteLength');
        assert.eq([ ...new Uint8Array(view.buffer) ], [ 0, 7, 8, 9 ], 'contents');
    }

    first.setUint8(0, 99);
    assert.eq(second.getUint8(0), 7, 'every receiver has its own copy');
} finally {
    sender.close();
    receivers.forEach(channel => channel.close());
}
