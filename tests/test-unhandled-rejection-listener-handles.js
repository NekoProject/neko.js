// An 'unhandledrejection' listener can handle the promise it was called for.
import assert from 'tjs:assert';

let events = 0;

addEventListener('unhandledrejection', e => {
    events++;
    e.promise.catch(() => {});
    e.preventDefault();
});

Promise.reject(new Error('handled in listener'));
await new Promise(resolve => setTimeout(resolve, 20));

assert.eq(events, 1, 'the event fires once');
