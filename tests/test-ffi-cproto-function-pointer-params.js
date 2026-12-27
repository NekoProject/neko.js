import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A parameter that is a pointer to a function takes a JSCallback, in all the ways C has
// to write one.
const { JSCallback, types } = FFI;
const prototypes = [
    'int call_callback(int (*fun)(int), int a);',
    'int call_callback(int (*)(int), int);',
    'int call_callback(int (*const fun)(int n), int a);',
    'int call_callback(int fun(int), int a);',
    'int call_callback(int (int), int);',
    'typedef int (*callback)(int); int call_callback(callback, int);',
    'typedef int callback(int); int call_callback(callback *fun, int a);',
    'typedef int callback(int); int call_callback(callback, int);',
];
const triple = new JSCallback(types.sint, [ types.sint ], n => n * 3);

for (const prototype of prototypes) {
    const { symbols, close } = FFI.dlopenCProto(sopath, prototype);

    assert.eq(symbols.call_callback(triple, 14), 42, prototype);
    assert.throws(() => symbols.call_callback({}, 1), /argument 1 must be a JSCallback/, prototype);
    close();
}

// The parameters of the function that is pointed at can be anything.
const { symbols, close } = FFI.dlopenCProto('c', `
    void qsort(void *base, size_t count, size_t width, int (*compare)(const void *, const void *));
`);
const values = new Int32Array([ 3, -1, 2 ]);
const compare = new JSCallback(types.sint, [ types.pointer, types.pointer ],
    (a, b) => FFI.read.i32(a) - FFI.read.i32(b));

symbols.qsort(FFI.bufferToPointer(new Uint8Array(values.buffer)), values.length, 4, compare);
assert.eq([ ...values ], [ -1, 2, 3 ]);

close();
