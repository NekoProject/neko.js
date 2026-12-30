import assert from 'neko:assert';

// Neither side of a Worker can send a symbol.

const url = URL.createObjectURL(new Blob([ `
    const errors = [];

    for (const value of [ Symbol('local'), [ Symbol('nested') ] ]) {
        try {
            self.postMessage(value);
            errors.push('no error');
        } catch (e) {
            errors.push(e.name);
        }
    }

    self.onmessage = e => self.postMessage({ received: e.data, errors });
` ]));
const worker = new Worker(url);
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

worker.onmessage = e => resolve(e.data);
worker.onmessageerror = () => reject(new Error('messageerror'));
worker.onerror = e => reject(new Error(`the worker failed: ${e.message}`));

try {
    for (const value of [ Symbol('local'), [ Symbol('nested') ] ]) {
        assert.throws(
            () => worker.postMessage(value),
            e => e instanceof DOMException && e.name === 'DataCloneError',
            'a symbol throws a DataCloneError'
        );
    }

    worker.postMessage('after');

    const { received, errors } = await promise;

    assert.eq(received, 'after', 'the first message is the one after the errors');
    assert.eq(errors, [ 'DataCloneError', 'DataCloneError' ], 'also in the Worker');
} finally {
    clearTimeout(timer);
    worker.terminate();
    URL.revokeObjectURL(url);
}
