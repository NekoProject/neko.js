// As in Node.js, an imported function with several results can return any iterable, and
// everything in it is read before the first value is converted. Anything else is a TypeError
// that stops the module (NJS-416).

import assert from 'neko:assert';

// (module
//   (import "env" "get" (func $get (result i32 i32)))
//   (import "env" "log" (func $log))
//   (func (export "run") (result i32 i32) call $get call $log))
const module = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 9, 2, 96, 0, 2, 127, 127, 96, 0, 0,
    2, 21, 2, 3, 101, 110, 118, 3, 103, 101, 116, 0, 0, 3, 101, 110, 118, 3, 108, 111, 103, 0, 1,
    3, 2, 1, 0,
    7, 7, 1, 3, 114, 117, 110, 0, 2,
    10, 8, 1, 6, 0, 16, 0, 16, 1, 11,
]));

let result;
let logged = 0;
const { run } = new WebAssembly.Instance(module, {
    env: {
        get: () => result,
        log() {
            logged++;
        },
    },
}).exports;

function* generate(...values) {
    yield* values;
}

const own = [ 1, 2 ];

own[Symbol.iterator] = () => generate(8, 9);

for (const [ what, value, expected ] of [
    [ 'a Set', new Set([ 7, 8 ]), [ 7, 8 ] ],
    [ 'a typed array', new Uint8Array([ 9, 10 ]), [ 9, 10 ] ],
    [ 'a string', '34', [ 3, 4 ] ],
    [ 'a generator', generate(5, 6), [ 5, 6 ] ],
    [ 'an array with an iterator of its own', own, [ 8, 9 ] ],
    [ 'nested arrays', [ [ 3 ], [ 4, 5 ] ], [ 3, 0 ] ],
    // eslint-disable-next-line no-sparse-arrays
    [ 'an array with a hole', [ , 4 ], [ 0, 4 ] ],
]) {
    result = value;
    logged = 0;
    assert.eq(run(), expected, what);
    assert.eq(logged, 1, what);
}

const throwing = error => ({
    valueOf() {
        throw error;
    },
});

function assertFails(what, value, check) {
    let error;

    result = value;
    logged = 0;

    try {
        run();
        assert.fail(`${what} is accepted`);
    } catch (e) {
        error = e;
    }

    check(error);
    assert.eq(logged, 0, `nothing runs after ${what}`);
}

const isTypeError = what => e => assert.ok(e instanceof TypeError, `${what}: ${e}`);

for (const [ what, value ] of Object.entries({
    'undefined': undefined,
    'null': null,
    'a number': 5,
    'an object': {},
    'an array-like object': { 0: 1, 1: 2, length: 2 },
    'a promise': Promise.resolve([ 1, 2 ]),
    'an iterator that is no function': { [Symbol.iterator]: 5 },
    'an iterator that is no object': { [Symbol.iterator]: () => 5 },
    'no values': [],
    'one value': [ 1 ],
    'three values': [ 1, 2, 3 ],
    'a Symbol among the values': [ 1, Symbol('s') ],
    'a BigInt among the values': [ 1n, 2 ],
})) {
    assertFails(what, value, isTypeError(what));
}

const error = new RangeError('stop');
const isError = e => assert.is(e, error);

assertFails('a getter that throws', {
    get [Symbol.iterator]() {
        throw error;
    },
}, isError);
assertFails('an iterator that throws', (function* () {
    yield 1;
    throw error;
})(), isError);
assertFails('the first conversion', [ throwing(error), throwing(new Error('not converted')) ], isError);
assertFails('the second conversion', [ 1, throwing(error) ], isError);

// The order of the steps, also if there are too many values.
{
    const steps = [];
    const list = function* (count) {
        for (let i = 1; i <= count; i++) {
            steps.push(`next ${i}`);
            yield {
                valueOf() {
                    steps.push(`convert ${i}`);

                    return i;
                },
            };
        }

        steps.push('done');
    };

    result = list(2);
    assert.eq(run(), [ 1, 2 ]);
    assert.eq(steps.join(), 'next 1,next 2,done,convert 1,convert 2');

    steps.length = 0;
    assertFails('a long generator', list(4), isTypeError('a long generator'));
    assert.eq(steps.join(), 'next 1,next 2,next 3,next 4,done');
}
