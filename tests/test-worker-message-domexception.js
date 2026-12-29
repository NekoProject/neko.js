import assert from 'neko:assert';
import path from 'neko:path';

// The reason of an aborted signal, sent to a Worker and back.

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-echo.js'));
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

worker.onmessage = e => resolve(e.data);
worker.onmessageerror = () => reject(new Error('messageerror'));
worker.onerror = e => reject(new Error(`the worker failed: ${e.message}`));

try {
    const { reason } = AbortSignal.abort();

    worker.postMessage(reason);

    const received = await promise;

    assert.ok(received instanceof DOMException, 'type');
    assert.is(received.name, 'AbortError', 'name');
    assert.is(received.message, reason.message, 'message');
    assert.is(received.code, 20, 'code');
    assert.is(received.stack, reason.stack, 'stack');
} finally {
    clearTimeout(timer);
    worker.terminate();
}
