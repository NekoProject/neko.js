import assert from 'neko:assert';
import { FFI } from './helpers/ffi.js';

// A `char[N]` takes a string and nothing else: null is not the text "null", and bytes are not
// the list of their numbers.
const { StaticStringType, defineStruct } = FFI;
const name = new StaticStringType(8, 'char[8]');
const named = defineStruct([ [ 'name', name ] ]);

assert.eq([ ...name.toBuffer('ab') ], [ 97, 98, 0, 0, 0, 0, 0, 0 ]);

for (const value of [ null, 123, [ 97 ], new Uint8Array([ 97 ]) ]) {
    assert.throws(() => name.toBuffer(value), TypeError);
    assert.throws(() => named.pack({ name: value }), TypeError);
}
