import assert from 'neko:assert';

const sender = new BroadcastChannel('domexception');
const receivers = [ new BroadcastChannel('domexception'), new BroadcastChannel('domexception') ];

function next(channel) {
    const { promise, resolve, reject } = Promise.withResolvers();
    const timer = setTimeout(() => reject(new Error('timeout')), 30000);

    channel.onmessage = e => {
        clearTimeout(timer);
        resolve(e.data);
    };
    channel.onmessageerror = () => reject(new Error('messageerror'));

    return promise;
}

try {
    const results = Promise.all(receivers.map(next));
    const error = new DOMException('oops', 'AbortError');

    sender.postMessage(error);

    const [ first, second ] = await results;

    for (const received of [ first, second ]) {
        assert.ok(received instanceof DOMException, 'type');
        assert.is(received.name, 'AbortError', 'name');
        assert.is(received.message, 'oops', 'message');
        assert.is(received.code, 20, 'code');
        assert.is(received.stack, error.stack, 'stack');
    }

    assert.isNot(first, second, 'every receiver has its own copy');
} finally {
    sender.close();
    receivers.forEach(channel => channel.close());
}
