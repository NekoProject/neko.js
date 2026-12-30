import assert from 'neko:assert';

const sender = new BroadcastChannel('symbol');
const receiver = new BroadcastChannel('symbol');
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

receiver.onmessage = e => resolve(e.data);
receiver.onmessageerror = () => reject(new Error('messageerror'));

try {
    for (const value of [ Symbol('local'), Symbol.for('registered'), [ Symbol('nested') ] ]) {
        assert.throws(
            () => sender.postMessage(value),
            e => e instanceof DOMException && e.name === 'DataCloneError',
            'a symbol throws a DataCloneError'
        );
    }

    sender.postMessage('after');
    assert.eq(await promise, 'after', 'the first message is the one after the errors');
} finally {
    clearTimeout(timer);
    sender.close();
    receiver.close();
}
