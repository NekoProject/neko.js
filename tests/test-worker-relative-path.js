// The path of a Worker is relative to the current directory at the time of the
// call, and can have forward slashes on every platform.

import assert from 'neko:assert';

import { x } from './helpers/file-url-mod.js';

neko.chdir(import.meta.dirname);

const worker = new Worker('helpers/worker-relative-import.js');

neko.chdir('..');

const { promise, resolve, reject } = Promise.withResolvers();
const timer = setTimeout(() => reject(new Error('timed out waiting for the worker')), 5000);

worker.onmessage = event => resolve(event.data);
worker.onerror = event => reject(new Error(event.message));

try {
    assert.eq(await promise, x, 'the worker and what it imports were found');
} finally {
    clearTimeout(timer);
    worker.terminate();
}
