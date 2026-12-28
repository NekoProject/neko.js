// The URL of a Blob starts the same worker as a string and as a URL object.
import assert from 'neko:assert';

async function runWorker(specifier) {
    const w = new Worker(specifier);
    const { promise, resolve, reject } = Promise.withResolvers();

    w.onmessage = ev => resolve(ev.data);
    w.onerror = ev => reject(ev.error);

    try {
        return await promise;
    } finally {
        w.terminate();
    }
}

const url = URL.createObjectURL(new Blob([ 'postMessage(import.meta.url)' ]));

assert.eq(await runWorker(url), url, 'string');
assert.eq(await runWorker(new URL(url)), url, 'URL object');

URL.revokeObjectURL(url);
