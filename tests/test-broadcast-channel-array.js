import assert from 'neko:assert';

const sender = new BroadcastChannel('array');
const receiver = new BroadcastChannel('array');
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

receiver.onmessage = e => resolve(e.data);
receiver.onmessageerror = () => reject(new Error('messageerror'));

try {
    sender.postMessage([ [ , undefined, 7, , ], Object.assign([ 1 ], { name: 'x' }) ]);
    assert.eq(
        await promise,
        [ [ , undefined, 7, , ], Object.assign([ 1 ], { name: 'x' }) ],
        'the message has the holes and the property'
    );
} finally {
    clearTimeout(timer);
    sender.close();
    receiver.close();
}
