import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A callback that returns void has no result to convert. Whatever the function returns is
// ignored, and the call that C made it from goes on and returns its own result.
const { dlopen, dlopenCProto, types, JSCallback } = FFI;
const { symbols, close } = dlopen(sopath, {
    call_void_callback: { args: [ types.jscallback(), 'int' ], returns: 'int' },
});

for (const result of [ undefined, null, 42, 'text', {}, new Uint8Array(64).fill(0xff) ]) {
    const seen = [];
    const callback = new JSCallback(types.void, [ types.sint ], n => {
        seen.push(n);

        return result;
    });

    assert.eq(symbols.call_void_callback(callback, 3), 3);
    assert.eq(seen, [ 0, 1, 2 ]);
}

close();

// The same through CFunction, which dlopen() uses for the types that fast_call can't
// convert, such as a flag.
const slow = dlopen(sopath, {
    call_void_callback: { args: [ types.jscallback(), 'bool_u32' ], returns: 'int' },
});
let calls = 0;
const count = new JSCallback(types.void, [ types.sint ], () => {
    calls++;
});

assert.eq(slow.symbols.call_void_callback(count, true), 1);
assert.eq(calls, 1);

slow.close();

// And with the callback type from a C header.
const header = dlopenCProto(sopath, `
    typedef void (*visitor)(int n);
    int call_void_callback(visitor fun, int count);
`);

assert.eq(header.symbols.call_void_callback(count, 2), 2);
assert.eq(calls, 3);

header.close();
