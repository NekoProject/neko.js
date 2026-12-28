import assert from 'neko:assert';

const { port1, port2 } = new MessageChannel();
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

port2.onmessage = e => resolve(e.data);
port2.onmessageerror = () => reject(new Error('messageerror'));

try {
    port1.postMessage([ [ , undefined, 7, , ], Object.assign([ 1 ], { name: 'x' }) ]);
    assert.eq(
        await promise,
        [ [ , undefined, 7, , ], Object.assign([ 1 ], { name: 'x' }) ],
        'the message has the holes and the property'
    );
    assert.throws(
        () => port1.postMessage(Object.assign([ 1 ], { run() {} })),
        e => e instanceof DOMException && e.name === 'DataCloneError',
        'a property that can not be copied'
    );
} finally {
    clearTimeout(timer);
    port1.close();
    port2.close();
}
