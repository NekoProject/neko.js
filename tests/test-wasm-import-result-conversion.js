// What an imported function returns is converted to the type that the module
// declares. An error of that conversion stops the module, and its caller gets it.

import assert from 'neko:assert';

const types = { i32: 127, i64: 126, f32: 125, f64: 124 };

// (module
//   (import "env" "get" (func $get (result T)))
//   (import "env" "log" (func $log))
//   (func (export "run") (result T) call $get call $log))
const moduleFor = type => new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, types[type], 96, 0, 0,
    2, 21, 2, 3, 101, 110, 118, 3, 103, 101, 116, 0, 0, 3, 101, 110, 118, 3, 108, 111, 103, 0, 1,
    3, 2, 1, 0,
    7, 7, 1, 3, 114, 117, 110, 0, 2,
    10, 8, 1, 6, 0, 16, 0, 16, 1, 11,
]));

// (module
//   (import "env" "get" (func $get (result i32)))
//   (import "env" "log" (func $log))
//   (func $start call $get drop call $log)
//   (start $start))
const startModule = new WebAssembly.Module(new Uint8Array([
    0, 97, 115, 109, 1, 0, 0, 0,
    1, 8, 2, 96, 0, 1, 127, 96, 0, 0,
    2, 21, 2, 3, 101, 110, 118, 3, 103, 101, 116, 0, 0, 3, 101, 110, 118, 3, 108, 111, 103, 0, 1,
    3, 2, 1, 1,
    8, 1, 2,
    10, 9, 1, 7, 0, 16, 0, 26, 16, 1, 11,
]));

let logged = 0;
const log = () => {
    logged++;
};
const instantiate = (module, get) => new WebAssembly.Instance(module, { env: { get, log } }).exports;

function assertFails(fn, check, what) {
    let thrown = false;

    logged = 0;

    try {
        fn();
    } catch (e) {
        thrown = true;
        check(e);
    }

    assert.ok(thrown, `${what} throws`);
    assert.eq(logged, 0, `nothing runs after ${what}`);
}

const error = new RangeError('bad conversion');
const isError = e => assert.is(e, error);

for (const type of Object.keys(types)) {
    let result;
    const { run } = instantiate(moduleFor(type), () => result);

    let conversions = 0;

    result = {
        valueOf() {
            conversions++;
            throw error;
        },
    };
    assertFails(run, isError, `a throwing valueOf for ${type}`);
    assert.eq(conversions, 1, `${type} is converted once`);

    const wrong = {
        'a Symbol': [ Symbol('s'), TypeError ],
        'an object without a primitive value': [ Object.create(null), TypeError ],
        ...type === 'i64' ? {
            'undefined': [ undefined, TypeError ],
            'null': [ null, TypeError ],
            'no number': [ 'abc', SyntaxError ],
            'a Number': [ 7, TypeError ],
            'a Number of more than 32 bits': [ 2 ** 40, TypeError ],
        } : {
            'a BigInt': [ 5n, TypeError ],
        },
    };

    for (const [ what, [ value, expected ] ] of Object.entries(wrong)) {
        result = value;
        assertFails(run, e => assert.ok(e instanceof expected, `${what} for ${type}: ${e}`), `${what} for ${type}`);
    }

    // The instance is still usable.
    for (const value of type === 'i64' ? [ 7n, '7', { valueOf: () => 7n } ] : [ 7, '7', { valueOf: () => 7 } ]) {
        result = value;
        logged = 0;
        assert.eq(Number(run()), 7, `${typeof value} for ${type}`);
        assert.eq(logged, 1);
    }
}

// What a function that returns nothing gives.
assert.eq(instantiate(moduleFor('i32'), () => {}).run(), 0);
assert.ok(Number.isNaN(instantiate(moduleFor('f64'), () => {}).run()));

const failing = {
    valueOf() {
        throw error;
    },
};

// In a start function.
assertFails(() => instantiate(startModule, () => failing), isError, 'a start function');

// Through the code of a second instance.
{
    const inner = instantiate(moduleFor('i32'), () => failing);
    const outer = instantiate(moduleFor('i32'), inner.run);

    assertFails(outer.run, isError, 'a second instance');
}

// The conversion can call the instance again.
{
    let depth = 0;
    const { run } = instantiate(moduleFor('i32'), () => ({
        valueOf() {
            if (depth++ > 0) {
                throw error;
            }

            assertFails(run, isError, 'a call within the conversion');

            return 11;
        },
    }));

    assert.eq(run(), 11);
    assert.eq(logged, 1);
}
