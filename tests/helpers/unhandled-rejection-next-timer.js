// Both timers are due in the same loop iteration.
setTimeout(async () => {
    throw new Error('async-timer-throws');
}, 1);

setTimeout(() => {
    console.log('timer ran');
    tjs.exit(0);
}, 1);

const t = performance.now();

while (performance.now() - t < 5) {
    // Busy wait.
}
