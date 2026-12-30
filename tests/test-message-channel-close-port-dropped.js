import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// A port also ends when its peer is lost: in a message that nobody gets, or because
// nothing refers to it and it can't get anything itself.

const { signal, done } = deadline(20_000);

const lose = {
    'message to a closed port'(port) {
        const outer = new MessageChannel();

        outer.port2.close();
        outer.port1.postMessage(null, [ port ]);
    },
    'message that was never read'(port) {
        const outer = new MessageChannel();

        outer.port1.postMessage(null, [ port ]);
        outer.port2.close();
    },
    'no reference'() {},
    'no reference, and its listener was removed'(port) {
        port.onmessage = () => {};
        port.onmessage = null;
    },
};

await Promise.all(Object.entries(lose).map(([ name, lose ]) => new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const { port1 } = channel;

    signal.addEventListener('abort', () => reject(new Error(`${name}: ${signal.reason.message}`)));
    port1.addEventListener('close', resolve);
    port1.start();
    lose(channel.port2);
})));

done();
assert.ok(!signal.aborted);
