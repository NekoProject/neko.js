// A worker stops itself while a digest is in flight: with self.close(), or with
// "throw", an uncaught error. The program exits once the worker is gone.
const stop = tjs.args.at(-1) === 'throw' ? 'throw new Error(\'boom\');' : 'self.close();';
const code = `
    crypto.subtle.digest('SHA-512', new Uint8Array(16 << 20)).then(() => console.log('digest completed'));
    ${stop}
`;
const url = URL.createObjectURL(new Blob([ code ], { type: 'text/javascript' }));
const w = new Worker(url);

URL.revokeObjectURL(url);

w.onerror = () => {};
