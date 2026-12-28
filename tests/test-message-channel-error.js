import assert from 'neko:assert';

const { port1, port2 } = new MessageChannel();
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

port2.onmessage = e => resolve(e.data);
port2.onmessageerror = () => reject(new Error('messageerror'));

try {
    const error = new TypeError('oops', { cause: new RangeError('inner', { cause: { code: 1 } }) });

    port1.postMessage({ error, again: error });

    const received = await promise;

    assert.ok(received.error instanceof TypeError, 'type');
    assert.isNot(received.error, error, 'received a copy');
    assert.is(received.error.message, 'oops', 'message');
    assert.is(received.error.stack, error.stack, 'stack');
    assert.is(received.again, received.error, 'the same error twice');

    const { cause } = received.error;

    assert.ok(cause instanceof RangeError, 'type of the cause');
    assert.is(cause.message, 'inner', 'message of the cause');
    assert.is(cause.stack, error.cause.stack, 'stack of the cause');
    assert.eq(cause.cause, { code: 1 }, 'cause of the cause');

    assert.throws(() => port1.postMessage(new Error('oops', { cause() {} })), Error, 'a cause that cannot be copied');
} finally {
    clearTimeout(timer);
    port1.close();
    port2.close();
}
