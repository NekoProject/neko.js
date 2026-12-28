import assert from 'neko:assert';

// The constructor passes on what reading or converting a name or a value throws. It doesn't return
// an object without that parameter.

const failure = new Error('failed');
const fail = () => {
    throw failure;
};
const unconvertible = { toString: fail };
const isFailure = err => err === failure;

for (const [ message, init ] of [
    [ 'value of an object', { a: '1', x: unconvertible, b: '2' } ],
    [ 'getter of an object', { a: '1', get x() {
        return fail();
    }, b: '2' } ],
    [ 'keys of an object', new Proxy({}, { ownKeys: fail }) ],
    [ 'name in a pair', [ [ 'a', '1' ], [ unconvertible, 'x' ] ] ],
    [ 'value in a pair', [ [ 'a', '1' ], [ 'x', unconvertible ] ] ],
    [ 'getter in a pair', [ [ 'a', '1' ], Object.defineProperty([ 'x', '' ], 1, { get: fail }) ] ],
    [ 'getter of an array', Object.defineProperty([ [ 'a', '1' ], null ], 1, { get: fail }) ],
]) {
    assert.throws(() => new URLSearchParams(init), isFailure, message);
}

for (const [ message, value ] of [
    [ 'symbol', Symbol('x') ],
    [ 'object without a prototype', Object.create(null) ],
]) {
    assert.throws(() => new URLSearchParams({ a: '1', x: value }), TypeError, message);
    assert.throws(() => new URLSearchParams([ [ 'a', '1' ], [ 'x', value ] ]), TypeError, `${message} in a pair`);
    assert.throws(() => new URLSearchParams([ [ 'a', '1' ], [ value, 'x' ] ]), TypeError, `${message} as a name`);
}

// Nothing is read once the constructor has failed.
const converted = [];
const log = name => ({ toString() {
    converted.push(name);

    return name;
} });

assert.throws(() => new URLSearchParams({ a: log('a'), x: unconvertible, b: log('b') }), isFailure);
assert.throws(() => new URLSearchParams([ [ log('c'), log('d') ], [ unconvertible, log('x') ], [ log('e'), 'f' ] ]), isFailure);
assert.deepEqual(converted, [ 'a', 'c', 'd' ]);
