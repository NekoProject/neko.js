// Makes a JSCallback, sends its address, and has C call it when a message arrives.
import { FFI, sopath } from './ffi.js';

const { JSCallback, types } = FFI;
const { symbols } = FFI.dlopen(sopath, {
    call_callback: { args: [ types.jscallback(), 'int' ], returns: 'int' },
});
const callback = new JSCallback(types.sint, [ types.sint ], n => n + 1);

self.onmessage = () => {
    self.postMessage(symbols.call_callback(callback, 41));
};
self.postMessage(callback.addr.value);
