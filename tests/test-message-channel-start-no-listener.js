import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// As in browsers and Node.js, start() asks for messages also if nothing listens for them,
// so those that arrive then are lost. That is also true once a listener was removed.

const { signal, done } = deadline(20_000);
const pause = () => new Promise(resolve => setTimeout(resolve, 20));

const start = {
    'never had a listener'(port) {
        port.start();
    },
    'listener removed'(port) {
        port.onmessage = () => {};
        port.onmessage = null;
        port.start();
    },
};

for (const [ name, startPort ] of Object.entries(start)) {
    const { port1, port2 } = new MessageChannel();

    startPort(port1);
    port2.postMessage('lost');
    await pause();

    const data = await new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error(`${name}: ${signal.reason.message}`)));
        port1.addEventListener('message', event => resolve(event.data));
        port2.postMessage('received');
    });

    assert.eq(data, 'received', name);
    port1.close();
}

done();
