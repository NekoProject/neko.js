import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// An exception in a callback that returns void reaches the caller of the C function, like
// that of any other callback.
const { symbols, close } = FFI.dlopen(sopath, {
    call_void_callback: { args: [ FFI.types.jscallback(), 'int' ], returns: 'int' },
});
const throwing = new FFI.JSCallback(FFI.types.void, [ FFI.types.sint ], () => {
    throw new Error('boom from void callback');
});

assert.throws(() => symbols.call_void_callback(throwing, 1), /^boom from void callback$/);

const working = new FFI.JSCallback(FFI.types.void, [ FFI.types.sint ], () => {});

assert.eq(symbols.call_void_callback(working, 1), 1);

close();
