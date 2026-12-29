import assert from 'neko:assert';
import path from 'neko:path';

// Properties with a symbol as their key and private fields are not sent to a Worker,
// and a Worker does not send them either.

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-symbol-keys.js'));
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

worker.onmessage = e => resolve(e.data);
worker.onmessageerror = () => reject(new Error('messageerror'));

class WithPrivate {
    #hidden = 1;
    shown = 2;
    [Symbol('local')] = 3;

    hasHidden() {
        return #hidden in this;
    }
}

try {
    const original = new WithPrivate();

    assert.ok(original.hasHidden(), 'the original has the private field');
    worker.postMessage(original);

    const { receivedKeys, hasHidden, own } = await promise;

    assert.eq(receivedKeys, [ 'shown' ], 'the Worker gets only the string keys');
    assert.ok(hasHidden, 'the object of the Worker has the private field');
    assert.eq(Reflect.ownKeys(own), [ 'shown' ], 'the Worker sends only the string keys');
} finally {
    clearTimeout(timer);
    worker.terminate();
}
