import assert from 'neko:assert';

// Copying takes time and memory for the elements, not for the length. The short array comes first:
// if its holes become elements, the test must not go on to the long ones.

assert.eq(Object.keys(structuredClone(new Array(3))), [], 'short array');

const MAX_LENGTH = 2 ** 32 - 1;
const empty = structuredClone(new Array(MAX_LENGTH));

assert.eq(empty.length, MAX_LENGTH, 'no elements: length');
assert.eq(Object.keys(empty), [], 'no elements: elements');

const list = [];

list[MAX_LENGTH - 1] = 'last';

const last = structuredClone(list);

assert.eq(last.length, MAX_LENGTH, 'only the last element: length');
assert.eq(Object.keys(last), [ String(MAX_LENGTH - 1) ], 'only the last element: elements');
assert.eq(last[MAX_LENGTH - 1], 'last', 'only the last element: value');

list[2 ** 31] = 'middle';
list[2 ** 31 - 1] = 'before';

const far = structuredClone(list);

assert.eq(
    Object.entries(far),
    [ [ String(2 ** 31 - 1), 'before' ], [ String(2 ** 31), 'middle' ], [ String(MAX_LENGTH - 1), 'last' ] ],
    'elements on both sides of 2 ** 31'
);
