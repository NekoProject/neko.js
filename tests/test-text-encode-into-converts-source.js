import assert from 'neko:assert';

// encodeInto() converts its source to a string, and `read` counts the code units of that string.

const encoder = new TextEncoder();

function encodeInto(source, size) {
    const destination = new Uint8Array(size);
    const result = encoder.encodeInto(source, destination);

    return [ result.read, result.written, new TextDecoder().decode(destination.subarray(0, result.written)) ];
}

assert.eq(encodeInto(123, 8), [ 3, 3, '123' ]);
assert.eq(encodeInto(123, 2), [ 2, 2, '12' ]);
assert.eq(encodeInto(null, 8), [ 4, 4, 'null' ]);
assert.eq(encodeInto(new String('ab'), 8), [ 2, 2, 'ab' ]);
assert.eq(encodeInto([ '€', '😀' ], 8), [ 4, 8, '€,😀' ]);
assert.eq(encodeInto([ '€', '😀' ], 7), [ 2, 4, '€,' ]);

// Unlike the input of encode(), the source has no default.
assert.eq(encodeInto(undefined, 16), [ 9, 9, 'undefined' ]);

let conversions = 0;

assert.eq(encodeInto({ toString: () => `${++conversions}` }, 8), [ 1, 1, '1' ]);
assert.eq(conversions, 1);

const untouched = new Uint8Array(4);

assert.throws(() => encoder.encodeInto(Symbol('x'), untouched), TypeError);
assert.eq([ ...untouched ], [ 0, 0, 0, 0 ]);
