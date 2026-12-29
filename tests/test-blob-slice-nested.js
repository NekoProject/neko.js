import assert from 'neko:assert';
import { nestedBlob, PADDING } from './helpers/nested-blob.js';

// slice() of a Blob that contains a Blob, which contains a Blob, and so on.

// Too many objects for a build that collects garbage before it allocates one.
if (neko.env.TJS_GC_STRESS) {
    neko.exit(0);
}

const DEPTH = 2000;
const padding = DEPTH * PADDING;
const start = nestedBlob('abcdef', DEPTH);
const end = nestedBlob('abcdef', DEPTH, { before: true });

async function check(slice, expected, message) {
    assert.eq(slice.size, expected.length, `${message}: size`);
    assert.eq(await slice.text(), expected, `${message}: text()`);
}

await check(start.slice(1, 5), 'bcde', 'in the innermost Blob');
await check(start.slice(4, 10), 'ef    ', 'from the innermost Blob on');
await check(start.slice(-2), '  ', 'without the innermost Blob');
await check(start.slice(4).slice(0, 3), 'ef ', 'a slice of a slice');
await check(end.slice(padding + 1, -1), 'bcde', 'in the innermost Blob at the end');
await check(end.slice(padding - 2, padding + 2), '  ab', 'up to the innermost Blob at the end');
await check(end.slice(0, 2), '  ', 'without the innermost Blob at the end');
assert.eq(start.slice(1, -1).size, start.size - 2, 'almost all of it');

// Every slice of a small one next to the same slice of a string.
const text = '0123456789abcdef';
const small = new Blob([ '01', new Blob([ '234', new Blob([ '5', new Blob([ '6789' ]) ]) ]), new Blob([ 'a' ]), 'bcdef' ]);

for (let i = 0; i <= text.length; i++) {
    for (let j = 0; j <= text.length; j++) {
        await check(small.slice(i, j), text.slice(i, j), `slice(${i}, ${j})`);
    }
}
