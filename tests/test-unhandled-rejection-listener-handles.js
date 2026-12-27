// An 'unhandledrejection' listener can handle the promise it was called for.
import assert from 'tjs:assert';

let events = 0;

const onRejection = e => {
    events++;
    e.promise.catch(() => {});
    e.preventDefault();
};

addEventListener('unhandledrejection', onRejection);

Promise.reject(new Error('handled in listener'));
await new Promise(resolve => setTimeout(resolve, 20));

// Or it would also prevent the failure of an assertion below.
removeEventListener('unhandledrejection', onRejection);

assert.eq(events, 1, 'the event fires once');
