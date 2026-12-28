import assert from 'neko:assert';
import path from 'neko:path';

// An error sent to a Worker and back.

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-echo.js'));
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

worker.onmessage = e => resolve(e.data);
worker.onmessageerror = () => reject(new Error('messageerror'));
worker.onerror = e => reject(new Error(`the worker failed: ${e.message}`));

try {
    const error = new TypeError('oops', { cause: new RangeError('inner') });

    worker.postMessage(error);

    const received = await promise;

    assert.ok(received instanceof TypeError, 'type');
    assert.is(received.message, 'oops', 'message');
    assert.is(received.stack, error.stack, 'stack');
    assert.ok(received.cause instanceof RangeError, 'type of the cause');
    assert.is(received.cause.message, 'inner', 'message of the cause');
    assert.is(received.cause.stack, error.cause.stack, 'stack of the cause');
} finally {
    clearTimeout(timer);
    worker.terminate();
}
