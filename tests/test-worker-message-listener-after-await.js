import assert from 'neko:assert';

import { workerMessages } from './helpers/worker-messages.js';

// Messages wait for a listener that the worker only adds after a top-level await.
const expected = [ 'ready', 'm1', 'm2', 'm3', 'late' ];

assert.eq(await workerMessages(`
    await sleep(50);
    onmessage = event => postMessage(event.data);
    postMessage('ready');
`), expected, 'onmessage');

assert.eq(await workerMessages(`
    await sleep(50);
    addEventListener('message', event => postMessage(event.data));
    postMessage('ready');
`), expected, 'addEventListener');
