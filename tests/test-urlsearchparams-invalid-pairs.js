import assert from 'neko:assert';

const iterable = iterator => ({ [Symbol.iterator]: () => iterator });

for (const [ message, init ] of [
    [ 'pair without a value', [ [ 'a' ] ] ],
    [ 'empty pair', [ [] ] ],
    [ 'pair of three', [ [ 'a', 'b', 'c' ] ] ],
    [ 'invalid pair after a valid one', [ [ 'a', 'b' ], [ 'c' ] ] ],
    [ 'iterable pair without a value', [ new Set([ 'a' ]) ] ],
    [ 'iterable pair of three', [ new Set([ 'a', 'b', 'c' ]) ] ],
    [ 'null as a pair', [ null ] ],
    [ 'string as a pair', [ 'ab' ] ],
    [ 'record as a pair', [ { a: 'b' } ] ],
    [ 'hole', [ , [ 'a', 'b' ] ] ],
    [ 'record with a symbol as a key', { a: 1, [Symbol('b')]: 2 } ],
    [ 'iterator that is not a function', { [Symbol.iterator]: 1 } ],
    [ 'iterator that is not an object', iterable(1) ],
    [ 'iterator without next()', iterable({}) ],
    [ 'result that is not an object', iterable({ next: () => 1 }) ],
]) {
    assert.throws(() => new URLSearchParams(init), TypeError, message);
}

// An invalid pair ends the loop early, so a generator runs its finally block.
let closed = 0;

function *invalid() {
    try {
        yield [ 'a' ];
    } finally {
        closed++;
        throw new Error('from finally');
    }
}

assert.throws(() => new URLSearchParams(invalid()), TypeError, 'the first error wins');
assert.eq(closed, 1);

// What the iterator throws reaches the caller, and there is nothing to close then.
const error = new Error('from next');
let caught;

try {
    new URLSearchParams(iterable({
        next() {
            throw error;
        },
        return() {
            closed++;
        },
    }));
} catch (e) {
    caught = e;
}

assert.eq(caught, error);
assert.eq(closed, 1);
