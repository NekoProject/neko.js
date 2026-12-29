import assert from 'neko:assert';

function errorOf(fn) {
    try {
        fn();
    } catch (e) {
        return e;
    }
}

// No API can copy `object`, on its own or in another one. The error names its class.
export function assertUncloneable(object, className) {
    const { port1, port2 } = new MessageChannel();
    const broadcast = new BroadcastChannel('uncloneable');
    const apis = {
        structuredClone: value => structuredClone(value),
        'MessagePort.postMessage': value => port1.postMessage(value),
        'BroadcastChannel.postMessage': value => broadcast.postMessage(value),
    };

    try {
        for (const [ api, copy ] of Object.entries(apis)) {
            for (const value of [ object, { a: [ object ] }, new Map([ [ 1, object ] ]) ]) {
                const error = errorOf(() => copy(value));

                assert.eq(error?.name, 'DataCloneError', `${api}: ${className}`);
                assert.ok(error.message.includes(className), `${api}: ${error.message}`);
            }
        }

        const error = errorOf(() => neko.engine.serialize({ object }));

        assert.ok(error instanceof TypeError, `neko.engine.serialize: ${className}`);
    } finally {
        port1.close();
        port2.close();
        broadcast.close();
    }
}
