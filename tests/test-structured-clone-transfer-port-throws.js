import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// Creating the new ports can run code of the program. What it throws is thrown by
// structuredClone(). The ports were transferred by then, so they all get 'close'.

const { signal, done } = deadline(30_000);
const channels = [ new MessageChannel(), new MessageChannel() ];
const transfer = channels.map(({ port1 }) => port1);
const parent = Object.getPrototypeOf(MessagePort);
const failure = new Error('no second port');
let calls = 0;

const closed = channels.flatMap(({ port1, port2 }) => [ port1, port2 ]).map(port => {
    const { promise, resolve, reject } = Promise.withResolvers();

    signal.addEventListener('abort', () => reject(signal.reason));
    port.addEventListener('close', resolve);

    return promise;
});

Object.setPrototypeOf(MessagePort, new Proxy(parent, {
    construct(target, args, newTarget) {
        if (++calls === 2) {
            throw failure;
        }

        return Reflect.construct(target, args, newTarget);
    }
}));

let error;

try {
    structuredClone({ transfer }, { transfer });
} catch (e) {
    error = e;
} finally {
    Object.setPrototypeOf(MessagePort, parent);
}

assert.is(error, failure, 'the error of the constructor');
assert.eq(calls, 2, 'the second port could not be created');

for (const port of transfer) {
    assert.throws(() => port.postMessage('x'), { name: 'InvalidStateError' }, 'the port was transferred');
}

await Promise.all(closed);
done();
