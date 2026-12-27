// An 'unhandledrejection' listener can handle another promise that is still
// waiting for its own event. That promise then gets no event.
import assert from 'tjs:assert';

const reasons = [];
const promises = [ 'first', 'second', 'third' ].map(reason => Promise.reject(reason));

addEventListener('unhandledrejection', e => {
    reasons.push(e.reason);
    e.preventDefault();

    if (e.reason === 'first') {
        promises[1].catch(() => {});
    }
});

await new Promise(resolve => setTimeout(resolve, 20));

assert.eq(reasons.join(), 'first,third', 'the promise handled in the listener gets no event');
