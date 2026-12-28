import assert from 'neko:assert';

// A port in the message that is not in the transfer list can't be sent, and nothing
// is transferred.

const outer = new MessageChannel();
const inner = new MessageChannel();
const other = new MessageChannel();
const closed = new MessageChannel();
const broadcast = new BroadcastChannel('port-in-message-not-listed');
const buffer = new ArrayBuffer(4);

closed.port1.close();
closed.port2.close();
outer.port2.onmessage = () => assert.fail('nothing should arrive');

function assertNotCloned(fn, message) {
    let error;

    try {
        fn();
    } catch (e) {
        error = e;
    }

    assert.eq(error?.name, 'DataCloneError', message);
}

assertNotCloned(() => outer.port1.postMessage({ p: inner.port2 }), 'no transfer list');
assertNotCloned(() => outer.port1.postMessage(inner.port2), 'the port is the message');
assertNotCloned(() => outer.port1.postMessage({ p: outer.port1 }), 'the sending port');
assertNotCloned(() => outer.port1.postMessage({ p: closed.port1 }), 'a closed port');
assertNotCloned(
    () => outer.port1.postMessage({ p: inner.port2, o: other.port2 }, [ other.port2, buffer ]),
    'only another port is listed'
);
assertNotCloned(() => broadcast.postMessage({ p: inner.port2 }), 'BroadcastChannel has no transfer list');
assertNotCloned(() => structuredClone({ p: inner.port2 }), 'structuredClone()');
assert.eq(buffer.byteLength, 4, 'the listed buffer is not detached');

for (const { port1, port2 } of [ inner, other ]) {
    const received = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('timeout')), 30000);

        port1.onmessage = e => {
            clearTimeout(timer);
            resolve(e.data);
        };
    });

    port2.postMessage('still works');
    assert.eq(await received, 'still works', 'the port is not transferred');
}

broadcast.close();

for (const { port1, port2 } of [ outer, inner, other ]) {
    port1.close();
    port2.close();
}
