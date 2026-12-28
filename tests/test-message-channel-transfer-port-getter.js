import assert from 'neko:assert';

// A getter in the message can close or transfer a port of the transfer list while the
// message is cloned. Nothing is sent then, and nothing else is transferred.

const outer = new MessageChannel();

outer.port2.onmessage = () => assert.fail('nothing should arrive');

function listWithGetter(getter) {
    const list = [ 0 ];

    Object.defineProperty(list, 0, { enumerable: true, get: getter });

    return list;
}

for (const how of [ 'close', 'transfer' ]) {
    const gone = new MessageChannel();
    const kept = new MessageChannel();
    const elsewhere = new MessageChannel();
    const buffer = new ArrayBuffer(4);
    const list = listWithGetter(() => {
        if (how === 'close') {
            gone.port2.close();
        } else {
            elsewhere.port1.postMessage('x', [ gone.port2 ]);
        }

        return 1;
    });

    let error;

    try {
        outer.port1.postMessage({ list, p: kept.port2 }, [ gone.port2, kept.port2, buffer ]);
    } catch (e) {
        error = e;
    }

    assert.eq(error?.name, 'DataCloneError', `${how}: throws a DataCloneError`);
    assert.eq(buffer.byteLength, 4, `${how}: the buffer is not detached`);

    const received = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 30000);

        kept.port1.onmessage = e => {
            clearTimeout(timer);
            resolve(e.data);
        };
    });

    kept.port2.postMessage('still works');
    assert.eq(await received, 'still works', `${how}: the other port is not transferred`);

    for (const { port1, port2 } of [ gone, kept, elsewhere ]) {
        port1.close();
        port2.close();
    }
}

outer.port1.close();
outer.port2.close();
