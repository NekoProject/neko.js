// A rejection made in an 'unhandledrejection' listener gets its own event before
// the next timer runs, as in Node.js.
import assert from 'tjs:assert';

const log = [];

const onRejection = e => {
    log.push(e.reason);
    e.preventDefault();

    if (e.reason < 4) {
        Promise.reject(e.reason + 1);
    }
};

addEventListener('unhandledrejection', onRejection);

const { promise, resolve } = Promise.withResolvers();

// All timers are due in the same loop iteration.
setTimeout(() => {
    Promise.reject(1);
}, 1);
setTimeout(() => log.push('timer'), 1);
setTimeout(resolve, 1);

const t = performance.now();

while (performance.now() - t < 5) {
    // Busy wait.
}

await promise;

// Or it would also prevent the failure of an assertion below.
removeEventListener('unhandledrejection', onRejection);

assert.eq(log.join(), '1,2,3,4,timer');
