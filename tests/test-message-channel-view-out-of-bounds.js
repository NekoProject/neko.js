import assert from 'neko:assert';

// Sending a view whose buffer has become too small for it throws, instead of
// delivering an empty array or a messageerror event.

const { port1, port2 } = new MessageChannel();
const received = [];
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

port2.onmessage = e => {
    received.push(e.data);

    if (e.data === 'last') {
        clearTimeout(timer);
        resolve();
    }
};
port2.onmessageerror = () => received.push('messageerror');

try {
    for (const View of [ Uint8Array, DataView ]) {
        for (const args of [ [ 0, 16 ], [ 8, 4 ], [ 8 ] ]) {
            const name = `${View.name} with ${args}`;
            const buffer = new ArrayBuffer(16, { maxByteLength: 32 });
            const view = new View(buffer, ...args);

            buffer.resize(4);
            assert.throws(() => port1.postMessage(view), Error, `${name}: throws`);
            assert.throws(() => port1.postMessage(view, [ buffer ]), Error, `${name}: throws with a transfer list`);
            assert.eq(buffer.detached, false, `${name}: the buffer is not transferred`);
        }
    }

    port1.postMessage('last');
    await promise;
    assert.eq(received, [ 'last' ], 'nothing else arrived');
} finally {
    port1.close();
    port2.close();
}
