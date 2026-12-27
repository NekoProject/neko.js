// 'unhandledrejection' fires after the callback that left the promise rejected and
// its microtasks, but before the next timer, as in Node.js.
import assert from 'tjs:assert';

const log = [];

const onRejection = e => {
    log.push(`event ${e.reason}`);
    e.preventDefault();
};

addEventListener('unhandledrejection', onRejection);

const { promise, resolve } = Promise.withResolvers();

// All timers are due in the same loop iteration.
setTimeout(() => {
    log.push('timer 1');
    Promise.reject('unhandled');

    const handled = Promise.reject('handled');

    queueMicrotask(() => {
        log.push('microtask');
        handled.catch(() => {});
    });
}, 1);
setTimeout(() => log.push('timer 2'), 1);
setTimeout(resolve, 1);

const t = performance.now();

while (performance.now() - t < 5) {
    // Busy wait.
}

await promise;

// Or it would also prevent the failure of an assertion below.
removeEventListener('unhandledrejection', onRejection);

assert.eq(log.join(), 'timer 1,microtask,event unhandled,timer 2');
