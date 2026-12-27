import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A library that hides the layout of a struct only declares it. That is enough to pass
// pointers to it around, in any of the ways C has to write that.
const headers = {
    'typedef of the pointer': `
        typedef struct test_handle *handle_t;
        handle_t open_test_handle(unsigned count);
        void close_test_handle(handle_t h);
    `,
    'typedef of the struct': `
        typedef struct test_handle test_handle;
        test_handle *open_test_handle(unsigned count);
        void close_test_handle(test_handle *h);
    `,
    'forward declaration': `
        struct test_handle;
        struct test_handle *open_test_handle(unsigned count);
        void close_test_handle(struct test_handle *h);
    `,
};

for (const [ name, header ] of Object.entries(headers)) {
    const { symbols, close } = FFI.dlopenCProto(sopath, header);
    const handle = symbols.open_test_handle(1);

    assert.ok(handle instanceof FFI.Pointer, name);
    assert.notOk(handle.isNull, name);

    // There is nothing to read without the definition.
    assert.throws(() => handle.deref(), /struct test_handle is an incomplete type/, name);

    symbols.close_test_handle(handle);
    close();
}

// The struct itself has no size, so it can't be passed, returned or contained.
for (const header of [
    'void f(struct opaque o);',
    'struct opaque f(int a);',
    'struct s { struct opaque o; };',
    'struct s { struct s inner; };',
    'typedef struct opaque opaque; void f(opaque o);',
]) {
    assert.throws(() => FFI.dlopenCProto(sopath, header), /Incomplete type struct/, header);
}

assert.throws(() => FFI.dlopenCProto(sopath, 'typedef missing *missing_ptr;'), /Unknown type missing/);
