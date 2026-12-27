import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// An array parameter is a pointer to its first element, with or without a length.
const values = new Uint8Array(new Int32Array([ 1, 2, 39 ]).buffer);

for (const prototype of [
    'int sum_ints(const int values[], int count);',
    'int sum_ints(const int values[3], int count);',
    'int sum_ints(const int [], int);',
    'int sum_ints(int values[static 3], int count);',
    'int sum_ints(int values[COUNT], int count);',
    'typedef int triple[3]; int sum_ints(triple values, int count);',
]) {
    const { symbols, close } = FFI.dlopenCProto(sopath, prototype);

    assert.eq(symbols.sum_ints(FFI.bufferToPointer(values), 3), 42, prototype);
    assert.eq(symbols.sum_ints(FFI.Pointer.createRefFromBuf(FFI.types.sint, values), 2), 3, prototype);
    close();
}

// So an array of char takes a string, like `char *`.
const { symbols, close } = FFI.dlopenCProto(sopath, 'int parse_int(char str[]);');

assert.eq(symbols.parse_int('42'), 42);

close();
