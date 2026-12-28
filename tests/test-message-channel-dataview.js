import assert from 'neko:assert';

const { port1, port2 } = new MessageChannel();

function send(value, transfer) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    port2.onmessage = e => {
        clearTimeout(timer);
        resolve(e.data);
    };
    port2.onmessageerror = () => reject(new Error('messageerror'));
    port1.postMessage(value, transfer);

    return promise;
}

try {
    const { buffer } = new Uint8Array([ 0, 7, 8, 9 ]);
    const view = new DataView(buffer, 1, 2);

    const copied = await send(view);

    assert.ok(copied instanceof DataView, 'received a DataView');
    assert.eq(copied.byteOffset, 1, 'byteOffset');
    assert.eq(copied.byteLength, 2, 'byteLength');
    assert.eq([ ...new Uint8Array(copied.buffer) ], [ 0, 7, 8, 9 ], 'contents');
    assert.eq(buffer.detached, false, 'the buffer of the sender is copied');

    const moved = await send({ view, buffer }, [ buffer ]);

    assert.is(moved.view.buffer, moved.buffer, 'the view uses the transferred buffer');
    assert.eq(moved.view.getUint8(0), 7, 'contents of the transferred buffer');
    assert.ok(buffer.detached, 'the buffer of the sender is detached');

    const shared = new DataView(new SharedArrayBuffer(8), 2);

    (await send(shared)).setUint8(0, 42);
    assert.eq(shared.getUint8(0), 42, 'a SharedArrayBuffer is shared');

    const tracking = await send(new DataView(new ArrayBuffer(8, { maxByteLength: 16 }), 2));

    tracking.buffer.resize(16);
    assert.eq(tracking.byteLength, 14, 'byteLength follows a resizable buffer');
} finally {
    port1.close();
    port2.close();
}
