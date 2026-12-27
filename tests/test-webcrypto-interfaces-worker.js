import assert from 'neko:assert';
import path from 'neko:path';

// A Worker has the interfaces of Web Crypto as globals too.

const { promise, resolve, reject } = Promise.withResolvers();
const worker = new Worker(path.join(import.meta.dirname, 'helpers', 'webcrypto-interfaces-worker.js'));

worker.onmessage = event => resolve(event.data);
worker.onerror = event => reject(event.error);

assert.eq(await promise, [ true, true, true, 'CryptoKey' ]);
worker.terminate();
