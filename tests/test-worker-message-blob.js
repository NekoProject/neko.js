import assert from 'neko:assert';
import path from 'neko:path';

// To a Worker and back, so both threads write and read a Blob.

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'worker-echo.js'));
const received = new Promise((resolve, reject) => {
    worker.onmessage = event => resolve(event.data);
    worker.onerror = event => reject(event.error);
});
const bytes = new Uint8Array(200000).map((_, i) => i * 7);

worker.postMessage({ blob: new Blob([ bytes ]).slice(1), file: new File([ bytes, 'end' ], 'a.txt') });

const { blob, file } = await received;

assert.ok(blob instanceof Blob);
assert.eq(await blob.bytes(), bytes.subarray(1));
assert.ok(file instanceof File);
assert.eq(file.name, 'a.txt');
assert.eq(await file.slice(-3).text(), 'end');
assert.eq((await file.bytes()).subarray(0, bytes.length), bytes);
worker.terminate();
