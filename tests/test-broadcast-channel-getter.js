import assert from 'neko:assert';

const sender = new BroadcastChannel('getter');
const receiver = new BroadcastChannel('getter');
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

receiver.onmessage = e => resolve(e.data);
receiver.onmessageerror = () => reject(new Error('messageerror'));

try {
    assert.throws(
        () => sender.postMessage([ () => {} ]),
        e => e instanceof DOMException && e.name === 'DataCloneError',
        'a function throws a DataCloneError'
    );
    assert.throws(() => sender.postMessage({
        get k() {
            throw new RangeError('stop');
        }
    }), { name: 'RangeError', message: 'stop' }, 'what a getter throws is thrown');

    sender.postMessage({
        get a() {
            return { n: 1 };
        }
    });
    assert.eq(await promise, { a: { n: 1 } }, 'the first message is the one after the errors');
} finally {
    clearTimeout(timer);
    sender.close();
    receiver.close();
}
