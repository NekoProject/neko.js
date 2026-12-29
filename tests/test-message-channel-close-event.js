import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// As in Node.js, both ports get one 'close' event when either is closed. The other port gets
// it after every message that was sent before.

const { signal, done } = deadline(20_000);
const { port1, port2 } = new MessageChannel();
const log = [];
const closed = [ port1, port2 ].map((port, i) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    port.addEventListener('close', event => {
        assert.ok(event instanceof Event);
        assert.eq(event.target, port);
        log.push(`port${i + 1} close`);
        resolve();
    });
}));

port2.onmessage = ({ data }) => log.push(data);

for (let i = 0; i < 3; i++) {
    port1.postMessage(i);
}

port1.close();
log.push('close() returned');
await Promise.all(closed);

assert.eq(log.filter(entry => entry !== 'port1 close'), [ 'close() returned', 0, 1, 2, 'port2 close' ]);

port1.close();
port2.close();
await new Promise(resolve => setTimeout(resolve, 20));
done();

assert.eq(log.length, 6, 'no second event');
