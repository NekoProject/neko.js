// Leaf worker: still has a digest in flight when it is terminated, so the code
// awaiting that must not run.
self.onmessage = () => {
    crypto.subtle.digest('SHA-512', new Uint8Array(8 * 1024 * 1024)).then(() => {
        console.log('digest continuation ran');
    });
    self.postMessage('started');
};
