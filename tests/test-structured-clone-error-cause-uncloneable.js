import assert from 'neko:assert';

// An error whose cause cannot be copied cannot be copied either, and nothing is
// transferred then.

const copy = (cause, buffer) => structuredClone(
    { buffer, error: new TypeError('oops', { cause }) },
    { transfer: [ buffer ] }
);

// The same error can be copied without the function.
const transferred = new ArrayBuffer(8);
const copied = copy({ list: [ 1 ] }, transferred);

assert.ok(copied.error instanceof TypeError, 'the error is copied');
assert.eq(copied.error.cause, { list: [ 1 ] }, 'the cause is copied');
assert.ok(transferred.detached, 'the buffer is transferred');

for (const [ name, cause ] of [
    [ 'a function', () => {} ],
    [ 'an object that contains a function', { list: [ 1 ], run() {} } ],
    [ 'an error whose cause is a function', new Error('inner', { cause: () => {} }) ],
]) {
    const buffer = new ArrayBuffer(8);

    assert.throws(() => copy(cause, buffer), Error, `the cause is ${name}`);
    assert.eq(buffer.detached, false, `the cause is ${name}: the buffer is not transferred`);
    assert.eq(buffer.byteLength, 8, `the cause is ${name}: the buffer keeps its length`);
}
