import assert from 'neko:assert';
import path from 'neko:path';


const w = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-neko-global.js'));
const { promise, resolve, reject } = Promise.withResolvers();

w.onerror = event => reject(new Error(`worker failed: ${event.message}`));
w.onmessage = event => resolve(event.data);

try {
    const { type, same } = await promise;

    assert.eq(type, 'object', 'the neko global is defined in a Worker');
    assert.ok(same, 'neko and tjs are the same object in a Worker');
} finally {
    w.terminate();
}
