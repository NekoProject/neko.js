import assert from 'neko:assert';

import { workerMessages } from './helpers/worker-messages.js';

// As in Node.js, messages wait again once the last listener is gone.
const expected = [ 'first m1', 'ready', 'm2', 'm3', 'late' ];

assert.eq(await workerMessages(`
    await new Promise(resolve => {
        addEventListener('message', function listener(event) {
            postMessage('first ' + event.data);
            removeEventListener('message', listener);
            resolve();
        });
    });
    await sleep(50);
    addEventListener('message', event => postMessage(event.data));
    postMessage('ready');
`), expected, 'removeEventListener');

assert.eq(await workerMessages(`
    await new Promise(resolve => {
        onmessage = event => {
            postMessage('first ' + event.data);
            onmessage = null;
            resolve();
        };
    });
    await sleep(50);
    onmessage = event => postMessage(event.data);
    postMessage('ready');
`), expected, 'onmessage = null');
