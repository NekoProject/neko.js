import assert from 'neko:assert';

const { port1, port2 } = new MessageChannel();
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

port2.onmessage = e => resolve(e.data);
port2.onmessageerror = () => reject(new Error('messageerror'));

try {
    for (const value of [ Symbol('local'), Symbol.for('registered'), [ Symbol('nested') ] ]) {
        const buffer = new ArrayBuffer(8);

        assert.throws(
            () => port1.postMessage(value, [ buffer ]),
            e => e instanceof DOMException && e.name === 'DataCloneError',
            'a symbol throws a DataCloneError'
        );
        assert.eq(buffer.detached, false, 'the buffer is not transferred');
    }

    port1.postMessage('after');
    assert.eq(await promise, 'after', 'the first message is the one after the errors');
} finally {
    clearTimeout(timer);
    port1.close();
    port2.close();
}
