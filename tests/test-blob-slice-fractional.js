import assert from 'neko:assert';

// The endpoints of Blob.prototype.slice() are converted to integers before they
// are used: the nearest one, and the even one of two that are equally near.

async function check(slice, expected, message) {
    assert.eq(slice.size, expected.length, `${message}: size`);
    assert.eq(await slice.text(), expected, `${message}: text()`);
    assert.eq((await slice.arrayBuffer()).byteLength, expected.length, `${message}: arrayBuffer()`);
}

const blobs = {
    'one part': new Blob([ 'abcdef' ]),
    'several parts': new Blob([ 'ab', new Blob([ 'c', 'de' ]), 'f' ]),
    'File': new File([ 'abc', 'def' ], 'name'),
};

const cases = [
    [ [ 1.25 ], 'bcdef' ],
    [ [ 1.75 ], 'cdef' ],
    [ [ 0, 2.25 ], 'ab' ],
    [ [ 0, 2.75 ], 'abc' ],
    [ [ 1.25, 3.75 ], 'bcd' ],

    // Halfway between two integers.
    [ [ 0, 0.5 ], '' ],
    [ [ 0, 1.5 ], 'ab' ],
    [ [ 0, 2.5 ], 'ab' ],
    [ [ 0, 3.5 ], 'abcd' ],

    // Negative ones count from the end.
    [ [ -1.25 ], 'f' ],
    [ [ -1.75 ], 'ef' ],
    [ [ -1.5 ], 'ef' ],
    [ [ -2.5 ], 'ef' ],
    [ [ 0, -2.25 ], 'abcd' ],
    [ [ -0.5 ], 'abcdef' ],
    [ [ 0, -0.5 ], '' ],

    [ [ '1.25', '3.75' ], 'bcd' ],
    [ [ NaN, 2 ], 'ab' ],
    [ [ 1, NaN ], '' ],
    [ [ 'x' ], 'abcdef' ],
    [ [ -Infinity, Infinity ], 'abcdef' ],
    [ [ Infinity ], '' ],
];

for (const [ name, blob ] of Object.entries(blobs)) {
    for (const [ args, expected ] of cases) {
        await check(blob.slice(...args), expected, `${name}, slice(${args.join(', ')})`);
    }

    await check(blob.slice(0.75, 4.5).slice(0.5, 1.5), 'bc', `${name}, slice of a slice`);
}

// Each argument is converted once, in order.
const order = [];
const convertible = (name, value) => ({
    [Symbol.toPrimitive]() {
        order.push(name);

        return value;
    }
});
const slice = blobs['one part'].slice(convertible('start', 1.5), convertible('end', 3.5), convertible('type', 'a/b'));

await check(slice, 'cd', 'objects');
assert.eq(slice.type, 'a/b', 'type');
assert.eq(order, [ 'start', 'end', 'type' ], 'order of the conversions');

assert.throws(() => blobs['one part'].slice(1n), TypeError, 'a BigInt is not a number');
