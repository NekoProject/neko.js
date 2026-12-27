// Both timers of the worker are due in the same loop iteration.
const code = `
    setTimeout(() => {
        self.close();
        queueMicrotask(() => self.postMessage('microtask'));
        self.postMessage('callback');
    }, 1);
    setTimeout(() => self.postMessage('next timer'), 1);

    const t = performance.now();

    while (performance.now() - t < 5) {}
`;
const url = URL.createObjectURL(new Blob([ code ], { type: 'text/javascript' }));
const w = new Worker(url);

URL.revokeObjectURL(url);

w.onmessage = e => console.log(e.data);
