// As in Node.js, a value that can't be converted to a string is an error. It crashed.
import assert from 'neko:assert';

assert.throws(() => neko.spawn([ neko.exePath, 'eval', '' ], { env: { NEKO_TEST: Symbol('value') } }), TypeError);
