import assert from 'neko:assert';

// Properties with a symbol as their key and private fields are not sent.

const sender = new BroadcastChannel('symbol-keys');
const receiver = new BroadcastChannel('symbol-keys');
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

receiver.onmessage = e => resolve(e.data);
receiver.onmessageerror = () => reject(new Error('messageerror'));

class WithPrivate {
    #hidden = 1;
    shown = 2;

    hasHidden() {
        return #hidden in this;
    }
}

try {
    const original = new WithPrivate();

    assert.ok(original.hasHidden(), 'the original has the private field');
    sender.postMessage({
        original,
        [Symbol('local')]: 3,
        [Symbol.for('registered')]: 4
    });

    const received = await promise;

    assert.eq(Reflect.ownKeys(received), [ 'original' ], 'only the string keys are sent');
    assert.eq(Reflect.ownKeys(received.original), [ 'shown' ], 'the private field is not sent');
} finally {
    clearTimeout(timer);
    sender.close();
    receiver.close();
}
