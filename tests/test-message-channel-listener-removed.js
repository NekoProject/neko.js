import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// As in Node.js, messages wait in a port that has lost its last listener for them, until
// there is one again.

const { signal, done } = deadline(20_000);
const pause = () => new Promise(resolve => setTimeout(resolve, 20));

// Each one ends with no listener. `log` gets what arrived before that.
const lose = {
    'onmessage set to null'(port) {
        port.onmessage = () => {};
        port.onmessage = null;
    },
    'onmessage set to null twice'(port) {
        port.onmessage = () => {};
        port.onmessage = null;
        port.onmessage = null;
    },
    'removeEventListener()'(port, log) {
        const listener = ({ data }) => log.push(data);

        port.addEventListener('message', listener);
        port.start();
        port.removeEventListener('message', listener);
    },
    'signal'(port, log) {
        const controller = new AbortController();

        port.addEventListener('message', ({ data }) => log.push(data), { signal: controller.signal });
        port.start();
        controller.abort();
    },
    'once'(port, log) {
        port.addEventListener('message', ({ data }) => log.push(data), { once: true });
        port.start();
    },
    'onmessage set to null while messages are delivered'(port, log) {
        port.onmessage = ({ data }) => {
            log.push(data);
            port.onmessage = null;
        };
    },
};

const listenAgain = {
    'onmessage'(port, listener) {
        port.onmessage = listener;
    },
    'addEventListener()'(port, listener) {
        port.addEventListener('message', listener);
    },
};

for (const [ loseName, loseListener ] of Object.entries(lose)) {
    for (const [ againName, again ] of Object.entries(listenAgain)) {
        const name = `${loseName}, then ${againName}`;
        const { port1, port2 } = new MessageChannel();
        const log = [];

        loseListener(port1, log);

        for (let i = 0; i < 4; i++) {
            port2.postMessage(i);
        }

        await pause();

        const early = log.length;

        assert.ok(early <= 1, `${name}: nothing is delivered without a listener`);

        await new Promise((resolve, reject) => {
            signal.addEventListener('abort', () => reject(new Error(`${name}: ${signal.reason.message}`)));
            again(port1, ({ data }) => {
                log.push(data);

                if (data === 3) {
                    resolve();
                }
            });
        });

        assert.eq(log, [ 0, 1, 2, 3 ], `${name}: every message arrives, in order`);
        port1.close();
    }
}

done();
