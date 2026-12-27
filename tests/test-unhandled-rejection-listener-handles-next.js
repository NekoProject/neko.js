// An 'unhandledrejection' listener can handle another promise that is still
// waiting for its own event. That promise then gets no event.
import assert from 'tjs:assert';

const reasons = [];
const promises = [ 'first', 'second', 'third' ].map(reason => Promise.reject(reason));

const onRejection = e => {
    reasons.push(e.reason);
    e.preventDefault();

    if (e.reason === 'first') {
        promises[1].catch(() => {});
    }
};

addEventListener('unhandledrejection', onRejection);

await new Promise(resolve => setTimeout(resolve, 20));

// Or it would also prevent the failure of an assertion below.
removeEventListener('unhandledrejection', onRejection);

assert.eq(reasons.join(), 'first,third', 'the promise handled in the listener gets no event');
