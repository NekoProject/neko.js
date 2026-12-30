// Code that a Worker passes to eval() imports from the directory of the Worker's script.

import assert from 'neko:assert';
import path from 'neko:path';

import expected from './helpers/own-url.js';

const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'eval-import-worker.js'));
const { promise, resolve, reject } = Promise.withResolvers();

worker.onmessage = event => resolve(event.data);
worker.onerror = event => reject(event.error ?? new Error(event.message));

try {
    assert.eq(await promise, expected);
} finally {
    worker.terminate();
}
