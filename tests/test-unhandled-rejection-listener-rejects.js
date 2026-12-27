// An 'unhandledrejection' listener that always rejects another promise doesn't
// keep timers from running. Two rejections have to be pending at the start.
import assert from 'tjs:assert';

let events = 0;
let stop = false;

addEventListener('unhandledrejection', e => {
    events++;
    e.preventDefault();

    if (!stop) {
        Promise.reject(new Error('rejected in listener'));
    }
});

Promise.reject(new Error('first'));
Promise.reject(new Error('second'));

await new Promise(resolve => setTimeout(resolve, 20));
stop = true;

assert.ok(events > 2, 'rejections made in the listener get an event too');
