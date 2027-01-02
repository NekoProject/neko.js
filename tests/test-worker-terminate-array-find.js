// terminate() stops a worker in find(), findLast(), findIndex() or findLastIndex() without
// freeing the value that the callback got a second time, which crashed the program.
for (const method of [ 'find', 'findLast', 'findIndex', 'findLastIndex' ]) {
    // fill() takes most of the time and doesn't notice terminate(), so the method does.
    const url = URL.createObjectURL(new Blob([ `onmessage = () => {
        const bytes = new Uint8Array(16 << 20);
        const values = Array.from({ length: 1000 }, (_, i) => ({ i }));
        postMessage('busy');
        for (;;) { values.${method}(() => { bytes.fill(1); }); }
    };` ]));

    for (let i = 0; i < 5; i++) {
        const w = new Worker(url);

        await new Promise(resolve => {
            w.onmessage = resolve;
            w.postMessage(null);
        });
        w.terminate();
    }

    URL.revokeObjectURL(url);
}
