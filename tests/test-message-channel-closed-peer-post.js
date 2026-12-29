import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// The program can't know when the other side closes, so a port whose peer is closed does not
// throw: what it posts is dropped. It can also still be transferred.

const { signal, done } = deadline(20_000);
const closeOf = port => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    port.addEventListener('close', resolve);
});

const { port1, port2 } = new MessageChannel();
const closed = closeOf(port2);

port2.onmessage = () => {};

port1.close();
port2.postMessage('before the event');
await closed;
port2.postMessage('after the event');

assert.throws(() => port2.postMessage(() => {}), { name: 'DataCloneError' });

const outer = new MessageChannel();
const received = Promise.withResolvers();

outer.port2.onmessage = ({ ports }) => received.resolve(ports[0]);
outer.port1.postMessage(null, [ port2 ]);
await closeOf(await received.promise);
outer.port1.close();
done();
