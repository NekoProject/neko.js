import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// One declaration can declare several names, and each has its own pointers and arrays.
const { symbols, types, close } = FFI.dlopenCProto(sopath, `
    struct list { int a, *b, c[2], (*d)(int); char e; };
    struct single { int a; int *b; int c[2]; int (*d)(int); char e; };
    typedef struct test { int a; char b; uint64_t c; } test_t, *test_ptr;
    int simple_func1(int a), parse_int(char *str);
    test_t return_struct_test(int a);
    char *sprint_struct_test(test_ptr);
`);
const list = types.get('struct list');
const single = types.get('struct single');

assert.eq(list.fields.map(([ name ]) => name), [ 'a', 'b', 'c', 'd', 'e' ]);
assert.eq(list.ffiType.offsets, single.ffiType.offsets);
assert.eq(list.size, single.size);

assert.eq(symbols.simple_func1(1), 2);
assert.eq(symbols.parse_int('42'), 42);
assert.is(types.get('test_t'), types.get('struct test'));
assert.is(types.get('test_ptr').type, types.get('struct test'));

const test = FFI.Pointer.createRef(types.get('test_t'), symbols.return_struct_test(1));

assert.eq(symbols.sprint_struct_test(test), 'a: 1, b: 98, c: 123');

close();
