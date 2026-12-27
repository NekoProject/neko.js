import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// The names of parameters are optional in a prototype, and `(void)` means that there are
// none. A word after a complete type is a name, the only word is the type.
const { Pointer } = FFI;
const { symbols, types, close } = FFI.dlopenCProto(sopath, `
    typedef int number;
    struct test { int a; char b; uint64_t c; };

    size_t sizeof_sint(void);
    int simple_func1(int);
    float simple_func2(const float);
    double simple_func3(double const);
    number call_callback(int (*)(int), number);
    int parse_int(char *);
    char *sprint_struct_byval_test(struct test);
    char *sprint_struct_test(struct test *);
`);

assert.eq(symbols.sizeof_sint(), 4);
assert.throws(() => symbols.sizeof_sint(1), /expected 0 arguments but got 1/);
assert.eq(symbols.simple_func1(1), 2);
assert.eq(symbols.simple_func2(1.5), 2.5);
assert.eq(symbols.simple_func3(1.5), 2.5);
assert.eq(symbols.parse_int('42'), 42);

const value = { a: 1, b: 2, c: 3 };

assert.eq(symbols.sprint_struct_byval_test(value), 'a: 1, b: 2, c: 3');
assert.eq(symbols.sprint_struct_test(Pointer.createRef(types.get('struct test'), value)), 'a: 1, b: 2, c: 3');

close();

// Types of several words, the ones that C allows to shorten, and a void with a name of
// its own.
const more = FFI.dlopenCProto(sopath, `
    typedef void nothing;
    int simple_func1(signed);
    size_t sizeof_sshort(nothing);
    unsigned long long sizeof_ulong();
`);

assert.eq(more.symbols.simple_func1(1), 2);
assert.eq(more.symbols.sizeof_sshort(), 2);
assert.ok(more.symbols.sizeof_ulong() >= 4);

more.close();

const widths = FFI.dlopenCProto(sopath, `
    struct widths { short a; short int b; signed c; long unsigned int d; long long e; unsigned f; };
`);

const { sshort, sint, ulong, sllong, uint } = FFI.types;
const expected = [ sshort, sshort, sint, ulong, sllong, uint ];

for (const [ i, [ name, type ] ] of widths.types.get('struct widths').fields.entries()) {
    assert.is(type, expected[i], name);
}

widths.close();
