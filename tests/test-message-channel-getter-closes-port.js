import assert from 'neko:assert';

// A getter closes or transfers the port that the message is being sent on. The receiver was chosen when
// postMessage() was called, so it still gets the message.

const changes = {
    'close()': port => port.close(),
    'transfer': port => {
        const other = new MessageChannel();

        other.port1.postMessage(null, [ port ]);
        other.port1.close();
        other.port2.close();
    },
};

for (const [ name, change ] of Object.entries(changes)) {
    const { port1, port2 } = new MessageChannel();
    const { promise, resolve, reject } = Promise.withResolvers();
    const timer = setTimeout(() => reject(new Error(`${name}: timeout`)), 30000);

    port2.onmessage = e => resolve(e.data);

    try {
        port1.postMessage(Object.defineProperty([ 0, 'last' ], 0, {
            enumerable: true,
            get() {
                change(port1);

                return 'first';
            }
        }));
        assert.eq(await promise, [ 'first', 'last' ], `${name}: the message arrives`);
        assert.throws(() => port1.postMessage(1), { name: 'InvalidStateError' }, `${name}: the port is gone`);
    } finally {
        clearTimeout(timer);
        port1.close();
        port2.close();
    }
}
