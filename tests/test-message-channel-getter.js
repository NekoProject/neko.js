import assert from 'neko:assert';

// postMessage() reads getters. If one throws, nothing is sent or transferred.

const { port1, port2 } = new MessageChannel();
const inner = new MessageChannel();

function nextMessage(port) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    port.onmessage = e => {
        clearTimeout(timer);
        resolve(e.data);
    };
    port.onmessageerror = () => reject(new Error('messageerror'));

    return promise;
}

try {
    const buffer = new ArrayBuffer(8);
    const reason = new RangeError('stop');
    let thrown;

    try {
        port1.postMessage({
            get k() {
                throw reason;
            }
        }, [ buffer, inner.port2 ]);
    } catch (error) {
        thrown = error;
    }

    assert.is(thrown, reason, 'postMessage() throws what the getter throws');
    assert.eq(buffer.detached, false, 'the buffer is not transferred');

    inner.port2.postMessage('still works');
    assert.eq(await nextMessage(inner.port1), 'still works', 'the port is not transferred');

    let read = 0;

    port1.postMessage({
        get a() {
            read++;

            return {
                get b() {
                    return [ 1, 2 ];
                }
            };
        }
    });
    assert.eq(read, 1, 'the getter is read once, before postMessage() returns');
    assert.eq(await nextMessage(port2), { a: { b: [ 1, 2 ] } }, 'the first message is the one after the error');
} finally {
    for (const port of [ port1, port2, inner.port1, inner.port2 ]) {
        port.close();
    }
}
