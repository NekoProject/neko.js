setTimeout(() => {
    // The executable is big and the threadpool small, so most of these are still
    // running when the loop stops.
    for (let i = 0; i < 16; i++) {
        tjs.readFile(tjs.exePath).then(() => {
            console.log('read completed');
            tjs.exit(0);
        });
    }

    throw new Error('uncaught-with-requests');
}, 1);
