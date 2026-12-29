import assert from 'neko:assert';

const { port1, port2 } = new MessageChannel();
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

port2.onmessage = e => resolve(e.data);
port2.onmessageerror = () => reject(new Error('messageerror'));

try {
    const error = new DOMException('oops', 'AbortError');

    port1.postMessage({ error, again: error, wrapped: new Error('outer', { cause: error }) });

    const received = await promise;

    assert.ok(received.error instanceof DOMException, 'type');
    assert.isNot(received.error, error, 'received a copy');
    assert.is(received.error.name, 'AbortError', 'name');
    assert.is(received.error.message, 'oops', 'message');
    assert.is(received.error.code, 20, 'code');
    assert.is(received.error.stack, error.stack, 'stack');
    assert.is(received.again, received.error, 'the same error twice');
    assert.is(received.wrapped.cause, received.error, 'the same error as a cause');
} finally {
    clearTimeout(timer);
    port1.close();
    port2.close();
}
