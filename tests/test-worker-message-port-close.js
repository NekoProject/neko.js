import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// Closing a port ends its peer on another thread, after the messages: when either side
// calls close(), and when the Worker that has the port stops.

const { signal, done } = deadline(20_000);
const url = URL.createObjectURL(new Blob([ `
    onmessage = ({ data, ports: [ port ] }) => {
        const log = [];

        port.addEventListener('close', () => postMessage(log));
        port.onmessage = event => log.push(event.data);
        port.postMessage('first');
        port.postMessage('last');

        if (data === 'close port') {
            port.close();
        } else if (data === 'close worker') {
            self.close();
        } else {
            postMessage('ready');
        }
    };
` ]));

async function run(action, whenReady) {
    const worker = new Worker(url);
    const { port1, port2 } = new MessageChannel();
    const log = [];

    await new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error(`${action}: ${signal.reason.message}`)));
        port1.onmessage = ({ data }) => log.push(data);
        port1.addEventListener('close', resolve);
        worker.onmessage = ({ data }) => data === 'ready' && whenReady(worker, port1);
        worker.postMessage(action, [ port2 ]);
    });
    worker.terminate();

    return log;
}

const both = [ 'first', 'last' ];

assert.eq(await run('close port'), both);
assert.eq(await run('close worker'), both);
assert.eq(await run('terminate', worker => worker.terminate()), both);

// The other way round.
const worker = new Worker(url);
const { port1, port2 } = new MessageChannel();

const log = await new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    worker.onmessage = ({ data }) => data !== 'ready' && resolve(data);
    worker.postMessage('listen', [ port2 ]);
    port1.postMessage(1);
    port1.postMessage(2);
    port1.close();
});

worker.terminate();
done();
assert.eq(log, [ 1, 2 ]);
