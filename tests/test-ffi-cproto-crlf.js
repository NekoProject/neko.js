import assert from 'neko:assert';
import { FFI, sopath } from './helpers/ffi.js';

// A header with the line ends of Windows.
const { symbols, close } = FFI.dlopenCProto(sopath, [
    '// a comment',
    '#define COUNT 3',
    'int simple_func1(int a);',
    'int parse_int(',
    '    char *str);',
    '',
].join('\r\n'));

assert.eq(symbols.simple_func1(1), 2);
assert.eq(symbols.parse_int('42'), 42);

close();
