import assert from 'neko:assert';

import { workerMessages } from './helpers/worker-messages.js';

// As in Node.js, they also wait if the worker's module ends without adding a listener.
assert.eq(await workerMessages(`
    setTimeout(() => {
        onmessage = event => postMessage(event.data);
        postMessage('ready');
    }, 50);
`), [ 'ready', 'm1', 'm2', 'm3', 'late' ]);
