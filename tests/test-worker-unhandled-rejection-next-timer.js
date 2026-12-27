// In a worker too, an unhandled rejection stops the program before the next timer
// runs, even if both are due in the same loop iteration.
import assert from 'tjs:assert';

const code = `
    setTimeout(async () => { throw new Error('async-timer-throws'); }, 1);
    setTimeout(() => postMessage('timer ran'), 1);
    const t = performance.now();
    while (performance.now() - t < 5);
`;
const url = URL.createObjectURL(new Blob([ code ], { type: 'text/javascript' }));
const w = new Worker(url);
URL.revokeObjectURL(url);

const { promise, resolve } = Promise.withResolvers();
w.onmessage = e => resolve(e.data);
w.onerror = e => {
    e.preventDefault();
    resolve(e.message);
};

assert.ok(/async-timer-throws/.test(await promise), 'the parent gets the error, not the message');
w.terminate();
