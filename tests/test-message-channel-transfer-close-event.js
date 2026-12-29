import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// As in Node.js, the MessagePort object that was transferred gets 'close', since it no longer
// works. The channel is still open: neither the other port nor the new object gets it.

const { signal, done } = deadline(20_000);
const { port1, port2 } = new MessageChannel();
const outer = new MessageChannel();
const log = [];
const old = Promise.withResolvers();
const echoed = Promise.withResolvers();

signal.addEventListener('abort', () => {
    old.reject(signal.reason);
    echoed.reject(signal.reason);
});
port1.addEventListener('close', () => log.push('peer'));
port1.onmessage = ({ data }) => echoed.resolve(data);
port2.addEventListener('close', () => {
    log.push('old object');
    old.resolve();
});

outer.port2.onmessage = ({ ports: [ port ] }) => {
    port.addEventListener('close', () => log.push('new object'));
    port.onmessage = ({ data }) => port.postMessage(data);
};

outer.port1.postMessage(null, [ port2 ]);
await old.promise;
port1.postMessage('still open');
assert.eq(await echoed.promise, 'still open');
await new Promise(resolve => setTimeout(resolve, 20));
assert.eq(log, [ 'old object' ]);

done();
port1.close();
outer.port1.close();
