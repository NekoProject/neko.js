import assert from 'neko:assert';

// Properties with a symbol as their key and private fields are not sent.

const { port1, port2 } = new MessageChannel();
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

port2.onmessage = e => resolve(e.data);
port2.onmessageerror = () => reject(new Error('messageerror'));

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
    port1.postMessage({
        original,
        [Symbol('local')]: 3,
        [Symbol.for('registered')]: 4
    });

    const received = await promise;

    assert.eq(Reflect.ownKeys(received), [ 'original' ], 'only the string keys are sent');
    assert.eq(Reflect.ownKeys(received.original), [ 'shown' ], 'the private field is not sent');
} finally {
    clearTimeout(timer);
    port1.close();
    port2.close();
}
