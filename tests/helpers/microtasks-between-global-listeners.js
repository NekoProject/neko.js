for (const type of [ 'load', 'unhandledrejection', 'error', 'beforeunload' ]) {
    addEventListener(type, event => {
        // For the last one, this would keep the program going.
        if (type !== 'beforeunload') {
            event.preventDefault();
        }

        console.log(`${type} 1`);
        queueMicrotask(() => console.log('microtask'));
    });
    addEventListener(type, () => console.log(`${type} 2`));
}

setTimeout(() => Promise.reject(new Error('rejected')), 1);
setTimeout(() => {
    throw new Error('thrown');
}, 20);
