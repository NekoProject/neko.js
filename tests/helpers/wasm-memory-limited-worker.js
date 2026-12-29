// See test-wasm-memory-address-space-worker.js.

const memories = Array.from({ length: 10 }, () => new WebAssembly.Memory({ initial: 16 }));
const url = URL.createObjectURL(new Blob([ 'postMessage("runs")' ], { type: 'text/javascript' }));
const worker = new Worker(url, { type: 'module' });

worker.onmessage = ({ data }) => {
    console.log(memories.length, data);
    worker.terminate();
};
