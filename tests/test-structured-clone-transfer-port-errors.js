import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// If structuredClone() can't copy the value or transfer one of the objects, nothing is
// transferred.

const { signal, done } = deadline(30_000);
const closed = new MessageChannel().port1;
const detached = new MessageChannel().port1;

closed.close();
structuredClone(null, { transfer: [ detached ] });

const getter = get => Object.defineProperty({}, 'x', { enumerable: true, get });

// Each gets a port and a buffer, and returns the value and the rest of the transfer list.
const cases = {
    'a port that is not listed': () => [ { p: new MessageChannel().port1 } ],
    'a port that is listed twice': port => [ null, port ],
    'a buffer that is listed twice': (_, buffer) => [ null, buffer ],
    'a closed port': () => [ null, closed ],
    'a transferred port': () => [ null, detached ],
    'an object that is not transferable': () => [ null, {} ],
    'a Proxy of a port': () => [ null, new Proxy(new MessageChannel().port1, {}) ],
    'a revoked Proxy of a port': () => {
        const { proxy, revoke } = Proxy.revocable(new MessageChannel().port1, {});

        revoke();

        return [ null, proxy ];
    },
    'an object that inherits from a port': () => [ null, Object.create(new MessageChannel().port1) ],
    'a function in the value': port => [ { port, fn() {} } ],
    'a getter that closes a port': () => {
        const { port1 } = new MessageChannel();

        return [ getter(() => port1.close()), port1 ];
    },
    'a getter that transfers a port': () => {
        const { port1 } = new MessageChannel();

        return [ getter(() => structuredClone(port1, { transfer: [ port1 ] }) && 1), port1 ];
    },
};

for (const [ name, prepare ] of Object.entries(cases)) {
    const { port1, port2 } = new MessageChannel();
    const buffer = new ArrayBuffer(4);
    const [ value, ...rest ] = prepare(port1, buffer);
    const received = Promise.withResolvers();

    signal.addEventListener('abort', () => received.reject(signal.reason));
    assert.throws(
        () => structuredClone({ value, port1 }, { transfer: [ port1, buffer, ...rest ] }),
        { name: 'DataCloneError' },
        name
    );
    assert.eq(buffer.byteLength, 4, `${name}: the buffer is not detached`);

    port2.onmessage = e => received.resolve(e.data);
    port1.postMessage('still works');
    assert.eq(await received.promise, 'still works', `${name}: the port is not transferred`);
    port1.close();
}

done();
