import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A callback without parameters, with and without a result.
const { dlopen, types, JSCallback } = FFI;
const { symbols, close } = dlopen(sopath, {
    call_callback_noargs: { args: [ types.jscallback() ], returns: 'int' },
    call_void_callback_noargs: { args: [ types.jscallback() ], returns: 'int' },
});
const seen = [];
const five = new JSCallback(types.sint, [], (...args) => {
    seen.push(args);

    return 5;
});
const nothing = new JSCallback(types.void, [], (...args) => {
    seen.push(args);
});

assert.eq(symbols.call_callback_noargs(five), 5);
assert.eq(symbols.call_void_callback_noargs(nothing), 1);
assert.eq(seen, [ [], [] ]);

close();
