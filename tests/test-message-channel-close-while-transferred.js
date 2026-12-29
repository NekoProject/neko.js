import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// The port at the other end is closed while this one is on its way inside a message.

const { signal, done } = deadline(20_000);
const { port1: sender, port2: moved } = new MessageChannel();
const { port1: outer1, port2: outer2 } = new MessageChannel();
const log = [];
const { promise, resolve, reject } = Promise.withResolvers();

signal.addEventListener('abort', () => reject(signal.reason));

outer2.onmessage = ({ ports: [ port ] }) => {
    port.addEventListener('close', () => {
        log.push('close');
        resolve();
    });
    port.onmessage = ({ data }) => log.push(data);
};

sender.postMessage('before');
outer1.postMessage(null, [ moved ]);
sender.postMessage('after');
sender.close();

await promise;
done();
outer1.close();

assert.eq(log, [ 'before', 'after', 'close' ]);
