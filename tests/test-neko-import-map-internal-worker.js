import assert from 'neko:assert';
import path from 'neko:path';


// neko:path exports what it imports from tjs:internal/path, so an import map must
// not apply to that import. This needs a Worker, because the main runtime has
// loaded neko:path before user code runs.
const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'import-map-internal-worker.js'));
const { promise, resolve, reject } = Promise.withResolvers();

worker.onmessage = event => resolve(event.data);
worker.onerror = event => reject(event.error ?? new Error(event.message));

try {
    assert.eq(await promise, { join: 'function', evalScript: 'undefined' }, 'neko:path is not replaced');
} finally {
    worker.terminate();
}
