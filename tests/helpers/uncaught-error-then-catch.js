// The interval is always due again when the rejection stops the loop, so its
// `catch` runs before the loop has stopped.
setInterval(() => {
    try {
        null.x;
    } catch {
        // Ignored.
    }
}, 1);

setTimeout(() => {
    const t = performance.now();

    while (performance.now() - t < 5) {
        // Busy wait.
    }

    Promise.reject(new Error('uncaught-then-catch'));
}, 5);
