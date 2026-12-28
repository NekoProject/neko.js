import assert from 'neko:assert';
import path from 'neko:path';

// A DataView goes to a Worker, which sends it back.

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-echo.js'));
const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timeout')), 30000);

worker.onmessage = e => resolve(e.data);
worker.onmessageerror = () => reject(new Error('messageerror'));

try {
    const { buffer } = new Uint8Array([ 0, 7, 8, 9 ]);
    const shared = new DataView(new SharedArrayBuffer(8), 2);

    worker.postMessage({ view: new DataView(buffer, 1, 2), buffer, shared }, [ buffer ]);
    assert.ok(buffer.detached, 'the buffer is transferred');

    const result = await promise;

    assert.ok(result.view instanceof DataView, 'received a DataView');
    assert.eq(result.view.byteOffset, 1, 'byteOffset');
    assert.eq(result.view.byteLength, 2, 'byteLength');
    assert.is(result.view.buffer, result.buffer, 'the view uses the transferred buffer');
    assert.eq([ ...new Uint8Array(result.buffer) ], [ 0, 7, 8, 9 ], 'contents');

    result.shared.setUint8(0, 42);
    assert.eq(shared.getUint8(0), 42, 'a SharedArrayBuffer is shared');
} finally {
    clearTimeout(timer);
    worker.terminate();
}
