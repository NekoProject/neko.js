import assert from 'neko:assert';

const sender = new BroadcastChannel('error');
const receivers = [ new BroadcastChannel('error'), new BroadcastChannel('error') ];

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
    const error = new TypeError('oops', { cause: { code: 1 } });

    sender.postMessage(error);

    const [ first, second ] = await results;

    for (const received of [ first, second ]) {
        assert.ok(received instanceof TypeError, 'type');
        assert.is(received.message, 'oops', 'message');
        assert.eq(received.cause, { code: 1 }, 'cause');
        assert.is(received.stack, error.stack, 'stack');
    }

    assert.isNot(first, second, 'every receiver has its own copy');
} finally {
    sender.close();
    receivers.forEach(channel => channel.close());
}
