import assert from 'neko:assert';

// As in Node.js, an exception of a listener in a worker that nothing handles ends the
// worker. The messages from before that arrive first.
const url = URL.createObjectURL(new Blob([ `
    onmessage = () => {
        const target = new EventTarget();

        target.addEventListener('x', () => {
            throw new RangeError('from the listener');
        });
        target.dispatchEvent(new Event('x'));
        postMessage('after dispatchEvent()');
        setTimeout(() => postMessage('timer'), 1);
    };
` ]));
const worker = new Worker(url);
const log = [];
const { promise, resolve } = Promise.withResolvers();

worker.onmessage = ({ data }) => log.push(data);
worker.onerror = ({ error }) => {
    log.push(`${error.name}: ${error.message}`);
    resolve();
};
worker.postMessage('go');

await promise;
await new Promise(done => setTimeout(done, 100));
worker.terminate();
URL.revokeObjectURL(url);

assert.eq(log, [ 'after dispatchEvent()', 'RangeError: from the listener' ]);
