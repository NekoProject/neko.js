import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// A getter closes the port that the message is being sent on, and takes its time after that.
// The receiver on the other thread still gets the message, and only then 'close'.

const { signal, done } = deadline(20_000);
const worker = new Worker(URL.createObjectURL(new Blob([ `
    onmessage = ({ ports: [ port ] }) => {
        const log = [];

        port.addEventListener('close', () => postMessage(log));
        port.onmessage = event => log.push(event.data);
        postMessage('ready');
    };
` ])));
const { port1, port2 } = new MessageChannel();

const log = await new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));

    worker.onmessage = ({ data }) => {
        if (data !== 'ready') {
            resolve(data);

            return;
        }

        port1.postMessage({
            get value() {
                port1.close();

                for (const end = performance.now() + 200; performance.now() < end;) {
                    // The other thread is not kept from running.
                }

                return 'sent';
            }
        });
    };

    worker.postMessage(null, [ port2 ]);
});

worker.terminate();
done();
assert.eq(log, [ { value: 'sent' } ]);
