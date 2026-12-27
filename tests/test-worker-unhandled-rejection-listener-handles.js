// In a worker, an 'unhandledrejection' listener can handle the promise it was
// called for.
import assert from 'tjs:assert';

const code = `
    addEventListener('unhandledrejection', e => {
        e.promise.catch(() => {});
        e.preventDefault();
    });
    Promise.reject(new Error('handled in listener'));
    setTimeout(() => postMessage('done'), 20);
`;
const url = URL.createObjectURL(new Blob([ code ], { type: 'text/javascript' }));
const w = new Worker(url);
URL.revokeObjectURL(url);

const { promise, resolve, reject } = Promise.withResolvers();
w.onmessage = e => resolve(e.data);
w.onerror = e => reject(new Error(`worker failed: ${e.message}`));

assert.eq(await promise, 'done', 'the worker keeps running');
w.terminate();
