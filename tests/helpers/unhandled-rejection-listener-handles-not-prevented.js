addEventListener('unhandledrejection', e => {
    e.promise.catch(() => {});
});

Promise.reject(new Error('not-prevented'));
