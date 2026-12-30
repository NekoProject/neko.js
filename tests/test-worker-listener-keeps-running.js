import assert from 'neko:assert';

import { deadline } from './helpers/deadline.js';

// A Worker that listens for messages goes on, however long nothing arrives.

const worker = new Worker(URL.createObjectURL(new Blob([ 'onmessage = event => postMessage(event.data)' ])));
const { signal, done } = deadline(20_000);

const answer = data => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason));
    worker.onmessage = event => resolve(event.data);
    worker.postMessage(data);
});

try {
    assert.eq(await answer('first'), 'first');
    await new Promise(resolve => setTimeout(resolve, 200));
    assert.eq(await answer('second'), 'second');
} finally {
    done();
    worker.terminate();
}
