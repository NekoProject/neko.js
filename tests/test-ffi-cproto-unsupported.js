import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// Declarations that can't be bound are an error that says so.
const cases = [
    [ 'int printf(const char *format, ...);', /'printf' is variadic/ ],
    [ 'extern int test_int;', /'test_int' is not a function/ ],
    [ 'int (*handler)(int);', /'handler' is not a function/ ],
    [ 'int f(int a, void b);', /'f' has a parameter of type void/ ],
    [ 'typedef int triple[3]; triple f(void);', /'f' returns an array/ ],
    [ 'int f(missing);', /Unknown type missing/ ],
    [ 'int f(missing *p);', /Unknown type missing/ ],
    [ 'enum color;', /enum is not supported/ ],
    [ 'union u { int a; float b; };', /union is not supported/ ],
    [ 'struct s { unsigned flag : 1; };', /Unexpected :/ ],
    [ 'struct s { struct { int a; }; };', /member without a name/ ],
    [ 'struct s { int; };', /Expected a name after int/ ],
    [ 'int;', /Expected a name after int/ ],
    // Used to be left out without a word.
    [ 'int simple_func1(int a)', /Expected ;/ ],
    [ 'int simple_func1(int a', /Expected ;/ ],
];

for (const [ header, message ] of cases) {
    assert.throws(() => FFI.dlopenCProto(sopath, header), message, header);
}
