// Has C call the JSCallback of a Worker, here and in the Worker, and prints the results.
import path from 'neko:path';

import { FFI, sopath } from './ffi.js';

const { symbols } = FFI.dlopen(sopath, {
    call_callback: { args: [ 'ptr', 'int' ], returns: 'int' },
});
const worker = new Worker(path.join(import.meta.dirname, 'ffi-callback-worker.js'));
const nextMessage = () => new Promise(resolve => {
    worker.onmessage = ({ data }) => resolve(data);
});
const address = await nextMessage();
const main = symbols.call_callback(FFI.createPointer(address), 41);
const own = nextMessage();

worker.postMessage(null);
console.log(JSON.stringify({ main, worker: await own }));
worker.terminate();
