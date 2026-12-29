import assert from 'neko:assert';
import { nestedBlob } from './helpers/nested-blob.js';

// A Worker whose script is in a Blob that contains a Blob, which contains a Blob, and so on.

// Too many objects for a build that collects garbage before it allocates one.
if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const url = URL.createObjectURL(nestedBlob('postMessage("ok")', 2000));
const worker = new Worker(url);

URL.revokeObjectURL(url);

const message = await new Promise((resolve, reject) => {
    worker.onmessage = event => resolve(event.data);
    worker.onerror = event => reject(event.error);
});

assert.eq(message, 'ok');
worker.terminate();
