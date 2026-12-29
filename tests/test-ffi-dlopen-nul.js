// The library or symbol before the null byte is another one than the program asked for.
import assert from 'neko:assert';

import { FFI, sopath } from './helpers/ffi.js';

const nulError = /^TypeError: .* must be a string without null bytes$/;
const type = { args: [ 'int' ], returns: 'int' };

assert.throws(() => FFI.dlopen(`${sopath}\0.png`, { simple_func1: type }), nulError, 'path');
assert.throws(() => FFI.dlopen(sopath, { 'simple_func1\0x': type }), nulError, 'symbol');
