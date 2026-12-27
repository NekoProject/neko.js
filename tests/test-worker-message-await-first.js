import assert from 'neko:assert';

import { workerMessages } from './helpers/worker-messages.js';

// A top-level await can wait for the first message. The others wait until the worker
// has a listener again.
assert.eq(await workerMessages(`
    const first = await new Promise(resolve => {
        addEventListener('message', event => resolve(event.data), { once: true });
    });

    postMessage('first ' + first);
    await sleep(50);
    onmessage = event => postMessage(event.data);
    postMessage('ready');
`), [ 'first m1', 'ready', 'm2', 'm3', 'late' ]);
