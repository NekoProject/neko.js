import assert from 'neko:assert';

import { workerMessages } from './helpers/worker-messages.js';

// As in Node.js, messages wait again once the last listener is gone.
const expected = [ 'first m1', 'ready', 'm2', 'm3', 'late' ];

assert.eq(await workerMessages(`
    addEventListener('message', function listener(event) {
        postMessage('first ' + event.data);
        removeEventListener('message', listener);
    });
    await sleep(50);
    addEventListener('message', event => postMessage(event.data));
    postMessage('ready');
`), expected, 'removeEventListener');

assert.eq(await workerMessages(`
    onmessage = event => {
        postMessage('first ' + event.data);
        onmessage = null;
    };
    await sleep(50);
    onmessage = event => postMessage(event.data);
    postMessage('ready');
`), expected, 'onmessage = null');
