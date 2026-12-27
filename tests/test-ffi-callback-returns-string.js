import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// C can use the memory behind a pointer for as long as it likes after a callback returned
// it. Nothing would keep a converted string alive for that long, so it is refused, as in
// Node.js. A pointer to memory that the program keeps is fine.
const { bufferToPointer, defineStruct, dlopenCProto, stringToBuffer, types, JSCallback } = FFI;
const { symbols, types: declared, close } = dlopenCProto(sopath, `
    struct str_test { char *s; int n; };
    int call_string_callback(const char *(*fun)(void));
    int call_struct_callback(struct str_test (*fun)(void));
`);
const text = stringToBuffer('kept\0');
const refused = { name: 'TypeError', message: /a JSCallback cannot return a string or a buffer/ };
const callString = (type, value) => symbols.call_string_callback(new JSCallback(type, [], () => value));

assert.throws(() => callString(types.string, 'text'), refused);
assert.throws(() => callString(types.buffer, text), refused);
assert.eq(callString(types.string, bufferToPointer(text)), 4);
assert.eq(callString(types.string, null), -1);
assert.eq(callString(types.string, undefined), -1);
assert.eq(callString(types.pointer, bufferToPointer(text)), 4);

// A struct can have strings in it.
const strTest = declared.get('struct str_test');
const packed = defineStruct([ [ 's', 'cstring' ], [ 'n', 'int' ] ]);
const callStruct = (type, value) => symbols.call_struct_callback(new JSCallback(type, [], () => value));

for (const type of [ strTest, packed ]) {
    assert.throws(() => callStruct(type, { s: 'text', n: 10 }), refused);
    assert.eq(callStruct(type, { s: null, n: 10 }), 9);
}

assert.eq(callStruct(strTest, { s: bufferToPointer(text), n: 10 }), 14);

close();
