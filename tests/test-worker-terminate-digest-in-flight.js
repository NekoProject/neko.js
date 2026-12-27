// terminate() waits for the digest the worker has in flight, but the code awaiting it
// does not run any more.
import assert from 'tjs:assert';

const code = `
    self.onmessage = e => {
        crypto.subtle.digest('SHA-512', new Uint8Array(16 << 20)).then(() => Atomics.store(e.data, 0, 1));
        self.postMessage('started');

        // Never yields, so that the digest can't complete before terminate().
        for (;;) {}
    };
`;
const url = URL.createObjectURL(new Blob([ code ], { type: 'text/javascript' }));
const w = new Worker(url);

URL.revokeObjectURL(url);

const ran = new Int32Array(new SharedArrayBuffer(4));
const started = new Promise(resolve => {
    w.onmessage = resolve;
});

w.postMessage(ran);
await started;
w.terminate();

assert.eq(Atomics.load(ran, 0), 0, 'the code awaiting the digest does not run');
