import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// A port that only sends is never started, and has to learn that nobody listens any more.
// Messages that wait in it come first.

const { signal, done } = deadline(20_000);
const log = [];

function open(name) {
    const { port1, port2 } = new MessageChannel();
    const closed = new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
        port2.addEventListener('close', () => {
            log.push(`${name} close`);
            resolve();
        });
    });

    return { port1, port2, closed };
}

// Nothing refers to its port2 but the channel.
const { port1, closed } = open('empty');

port1.close();
await closed;
assert.eq(log, [ 'empty close' ]);

const waiting = open('waiting');

waiting.port1.postMessage('message');
waiting.port1.close();
await new Promise(resolve => setTimeout(resolve, 20));
assert.eq(log, [ 'empty close' ], 'not before the message');

waiting.port2.onmessage = ({ data }) => log.push(data);
await waiting.closed;
done();
assert.eq(log, [ 'empty close', 'message', 'waiting close' ]);
