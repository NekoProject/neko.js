import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A pointer to a struct can be declared before the struct is defined: by its own
// members, by a typedef and by a prototype. It points at the definition all the same.
const { Pointer } = FFI;
const { symbols, types, close } = FFI.dlopenCProto(sopath, `
    struct test return_struct_test(int a);
    typedef struct test_handle_entry *entry_ptr;
    struct test_handle_entry *get_next_entry(struct test_handle *h);

    struct test_handle { unsigned count; unsigned max; entry_ptr entry; };
    struct test_handle *open_test_handle(unsigned count);
    void close_test_handle(struct test_handle *h);

    struct test_handle_entry { int a; };
    struct test { int a; char b; uint64_t c; };
    struct node { int value; struct node *next; };
`);

assert.eq(symbols.return_struct_test(10), { a: 10, b: 'b'.charCodeAt(0), c: 123 });
assert.is(types.get('entry_ptr').type, types.get('struct test_handle_entry'));

const handle = symbols.open_test_handle(2);

assert.eq(symbols.get_next_entry(handle).deref(), { a: 1 });

const { count, max, entry } = handle.deref();

assert.eq([ count, max, entry.deref() ], [ 1, 2, { a: 1 } ]);

symbols.close_test_handle(handle);

const node = types.get('struct node');
const last = Pointer.createRef(node, { value: 2, next: null });
const first = Pointer.createRef(node, { value: 1, next: last });
const { value, next } = first.deref();

assert.eq(value, 1);
assert.eq(next.deref().value, 2);
assert.ok(next.deref().next.isNull);

close();
