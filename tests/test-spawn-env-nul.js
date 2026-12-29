// The child would get only what is before the null byte.
import assert from 'neko:assert';

const nulError = /^TypeError: .* must be a string without null bytes$/;
const args = [ neko.exePath, 'eval', 'console.log(1)' ];

for (const [ name, env ] of Object.entries({
    'name': { 'NEKO_TEST\0X': 'value' },
    'value': { NEKO_TEST: 'secret\0.png' },
    'value after a valid one': { NEKO_FIRST: 'value', NEKO_TEST: 'secret\0.png' },
})) {
    assert.throws(() => neko.spawn(args, { env }), nulError, name);
}
