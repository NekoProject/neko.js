import assert from 'neko:assert';
import path from 'neko:path';

// Blobs that wait in the inbox of a Worker when it stops are dropped with their message.

for (const how of [ 'close', 'throw' ]) {
    const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-stop-on-message.js'));
    const messages = [];
    const { promise, resolve } = Promise.withResolvers();

    worker.onmessage = event => {
        messages.push(event.data);

        if (event.data === 'ready') {
            for (let i = 0; i < 20; i++) {
                worker.postMessage({ how, i, blob: new Blob([ 'abc' ]), file: new File([ 'abc' ], 'a') });
            }
        } else if (how === 'close') {
            resolve();
        }
    };
    worker.onerror = resolve;
    await promise;
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.eq(messages, [ 'ready', 0 ]);
}
