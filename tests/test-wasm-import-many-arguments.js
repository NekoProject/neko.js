// An imported function gets every argument, no matter how many the module declares.

import assert from 'neko:assert';

const encoder = new TextEncoder();

function unsigned(n) {
    const bytes = [];

    for (; n > 127; n >>>= 7) {
        bytes.push(n & 127 | 128);
    }

    return [ ...bytes, n ];
}

function signed(n) {
    const bytes = [];

    for (; n < -64n || n > 63n; n >>= 7n) {
        bytes.push(Number(n & 127n) | 128);
    }

    return [ ...bytes, Number(n & 127n) ];
}

const floatBytes = (FloatArray, n) => [ ...new Uint8Array(new FloatArray([ n ]).buffer) ];
const vector = items => [ ...unsigned(items.length), ...items.flat() ];
const section = (id, items) => {
    const bytes = vector(items);

    return [ id, ...unsigned(bytes.length), ...bytes ];
};
const name = s => vector([ ...encoder.encode(s) ]);

// The type, the constant and the value of argument n. All values differ, and an i64
// is too large for a Number.
const kinds = [
    n => [ 127, [ 65, ...signed(BigInt(-1 - n)) ], -1 - n ],
    n => [ 126, [ 66, ...signed(2n ** 40n + BigInt(n)) ], 2n ** 40n + BigInt(n) ],
    n => [ 125, [ 67, ...floatBytes(Float32Array, n + 0.5) ], n + 0.5 ],
    n => [ 124, [ 68, ...floatBytes(Float64Array, n + 0.1) ], n + 0.1 ],
];

// (module
//   (import "env" "log" (func $log (param T0 T1 ...) (result i32)))
//   (func (export "run") (result i32) (call $log (T0.const V0) (T1.const V1) ...))
//   (func $start (drop (call $log (T0.const V0) (T1.const V1) ...)))
//   (start $start))                                             ;; if `start` is set
function build(args, start) {
    const constants = args.flatMap(([ , constant ]) => constant);
    const func = code => {
        const body = [ 0, ...constants, 16, 0, ...code, 11 ];

        return [ ...unsigned(body.length), ...body ];
    };

    return new WebAssembly.Module(new Uint8Array([
        0, 97, 115, 109, 1, 0, 0, 0,
        ...section(1, [
            [ 96, ...vector(args.map(([ type ]) => type)), 1, 127 ],
            [ 96, 0, 1, 127 ],
            [ 96, 0, 0 ],
        ]),
        ...section(2, [ [ ...name('env'), ...name('log'), 0, 0 ] ]),
        ...section(3, [ 1, 2 ]),
        ...section(7, [ [ ...name('run'), 0, 1 ] ]),
        ...start ? [ 8, 1, 2 ] : [],
        ...section(10, [ func([]), func([ 26 ]) ]),
    ]));
}

function assertArguments(actual, args, what) {
    assert.eq(actual.length, args.length, `number of arguments of ${what}`);

    for (let n = 0; n < args.length; n++) {
        assert.is(actual[n], args[n][2], `argument ${n} of ${what}`);
    }
}

// 1000 is the most that Node.js allows.
for (const count of [ 31, 32, 33, 34, 200, 1000 ]) {
    const args = Array.from({ length: count }, (_, n) => kinds[n % kinds.length](n));
    let received = [];
    const env = {
        log(...values) {
            received.push(values);

            return values.length;
        },
    };

    const { run } = new WebAssembly.Instance(build(args, false), { env }).exports;

    for (let call = 0; call < 3; call++) {
        assert.eq(run(), count, `result with ${count} arguments`);
    }

    assert.eq(received.length, 3);
    received.forEach(values => assertArguments(values, args, `a call with ${count}`));

    received = [];
    new WebAssembly.Instance(build(args, true), { env });
    assert.eq(received.length, 1);
    assertArguments(received[0], args, `a start function with ${count}`);

    // A function that declares fewer parameters
    let first;
    const few = new WebAssembly.Instance(build(args, false), {
        env: {
            log(a) {
                first = a;

                return arguments.length;
            },
        },
    });

    assert.eq(few.exports.run(), count);
    assert.is(first, args[0][2]);

    // An error, and a call within the call
    const error = new RangeError('stop');
    let depth = 0;
    const nested = new WebAssembly.Instance(build(args, false), {
        env: {
            log(...values) {
                if (depth++ > 0) {
                    throw error;
                }

                let caught;

                try {
                    nested.exports.run();
                } catch (e) {
                    caught = e;
                }

                assert.is(caught, error);
                assertArguments(values, args, `an outer call with ${count}`);

                return 7;
            },
        },
    });

    assert.eq(nested.exports.run(), 7);
    assert.eq(depth, 2);
}
