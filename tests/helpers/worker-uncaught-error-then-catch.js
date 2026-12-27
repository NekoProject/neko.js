const code = `
    setInterval(() => { try { null.x; } catch {} }, 1);
    setTimeout(() => {
        const t = performance.now();
        while (performance.now() - t < 5);
        Promise.reject(new Error('worker-uncaught-then-catch'));
    }, 5);
`;
const url = URL.createObjectURL(new Blob([ code ], { type: 'text/javascript' }));

new Worker(url);
URL.revokeObjectURL(url);
