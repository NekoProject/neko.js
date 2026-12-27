import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A typedef of a pointer type is that pointer type: it has the width of a pointer in a
// struct, and it converts arguments and results like the type written out.
const { types } = FFI;
const { symbols, types: declared, close } = FFI.dlopenCProto(sopath, `
    typedef int *int_ptr;
    typedef int_ptr *int_ptr_ptr;
    typedef char *text;
    typedef void *handle;

    struct aliased { char a; int_ptr p; char b; text s; handle h; int_ptr_ptr pp; int n; };
    struct direct { char a; int *p; char b; char *s; void *h; int **pp; int n; };

    int parse_int(text s);
    text int_to_string(int a);
    handle open_test_handle(unsigned count);
    void close_test_handle(handle h);
`);

assert.is(declared.get('text'), types.string);
assert.is(declared.get('handle'), types.pointer);
assert.is(declared.get('int_ptr'), declared.get('int*'));
assert.eq(declared.get('int_ptr').size, types.pointer.size);
assert.is(declared.get('int_ptr').type, types.sint);

// The levels of an alias and of its use add up.
assert.is(declared.get('int_ptr_ptr'), declared.get('int**'));
assert.eq(declared.get('int_ptr_ptr').level, 2);

const aliased = declared.get('struct aliased');
const direct = declared.get('struct direct');

assert.eq(aliased.ffiType.offsets, direct.ffiType.offsets);
assert.eq(aliased.size, direct.size);

for (const [ i, [ name, type ] ] of aliased.fields.entries()) {
    assert.is(type, direct.fields[i][1], name);
}

assert.eq(symbols.parse_int('42'), 42);
assert.eq(symbols.int_to_string(7), '7');

const handle = symbols.open_test_handle(1);

assert.ok(handle !== undefined && handle !== null);
symbols.close_test_handle(handle);

close();
